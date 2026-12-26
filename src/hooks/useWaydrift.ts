'use client';

import {useNarration} from './useNarration'
import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AgentTraceStep,
  AreaCandidate,
  DayPlan,
  ParsedIntent,
  PlanRequestInput,
  PlanStreamEvent,
  RawPlace,
  RedriftProposal,
  RedriftTrigger,
  SavedPlanEntry,
  SpiritMood,
} from '@/types/waydrift';
import {
  listSavedPlans,
  removeSavedPlan,
  savePlanSnapshot,
} from '@/lib/storage/savedPlans';

export interface StopAlternativeOption {
  place: RawPlace;
  distanceMeters: number;
  estimatedCost: number;
  priceConfidence: string;
  openingHoursStatus: string;
  openingHoursNote: string;
  categoryAsset: string;
}

export function useWaydrift() {
  const [plan, setPlan] = useState<DayPlan | null>(null);
  const [previousPlan, setPreviousPlan] = useState<DayPlan | null>(null);
  const [isPlanning, setIsPlanning] = useState(false);
  const [isRedrifting, setIsRedrifting] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [spiritMood, setSpiritMood] = useState<SpiritMood>('idle');
  const [traceSteps, setTraceSteps] = useState<AgentTraceStep[]>([]);
  const [clarifyState, setClarifyState] = useState<{
    query: string;
    candidates: AreaCandidate[];
    parsedIntent: ParsedIntent;
    originalInput: PlanRequestInput;
  } | null>(null);
  const [redriftProposal, setRedriftProposal] = useState<RedriftProposal | null>(null);
  const [errorState, setErrorState] = useState<{
    code: string;
    message: string;
    suggestions: string[];
  } | null>(null);
  const [savedPlans, setSavedPlans] = useState<SavedPlanEntry[]>([]);
  const {isSpeaking,stopSpeaking,play,voiceStatus,spokenText,dialogueKey}=useNarration()

  const viaBrowser = useRef(false)
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    setSavedPlans(listSavedPlans());
  }, []);

  const cancelPlan = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsPlanning(false);
    setStatusMessage('');
    setSpiritMood(plan ? plan.spirit.mood : 'idle');
  }, [plan]);

  const submitPlan = useCallback(async (input: PlanRequestInput) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsPlanning(true);
    setErrorState(null);
    setClarifyState(null);
    setRedriftProposal(null);
    setTraceSteps([]);
    setSpiritMood('thinking');
    setStatusMessage('Starting live checks…');

    let complete=false
    function receive(event:PlanStreamEvent){
      if(controller.signal.aborted)throw new DOMException('Cancelled','AbortError')
      if(['plan','error','clarify'].includes(event.type))complete=true
      if (event.type === 'status') {
        setStatusMessage(event.message);
        setSpiritMood(event.mood);
      } else if (event.type === 'trace_step') {
        setTraceSteps((prev) => [...prev, event.step]);
      } else if (event.type === 'clarify') {
        setClarifyState({
          query: event.query,
          candidates: event.candidates,
          parsedIntent: event.parsedIntent,
          originalInput: input,
        });
        setSpiritMood('idle');
      } else if (event.type === 'plan') {
        setPlan({...event.plan,browserLookup:viaBrowser.current});
        setPreviousPlan(null);
        setSpiritMood(event.plan.spirit.mood);
        setStatusMessage('');
      } else if (event.type === 'error') {
        setErrorState({
          code: event.code,
          message: event.message,
          suggestions: event.suggestions,
        });
        setSpiritMood('idle');
      }
    }
    async function planLocally(){
      setTraceSteps([])
      setStatusMessage('Checking public map services in your browser…')
      const {runWaydriftAgent}=await import('@/lib/agent/planner')
      await runWaydriftAgent(input,receive)
    }
    try {
      if(viaBrowser.current){await planLocally();return}
      const res = await fetch('/api/plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
        signal: controller.signal,
      });

      if (!res.ok || !res.body) {
        throw new Error(`Planning request failed (HTTP ${res.status})`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (controller.signal.aborted) return;
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const frames = buffer.split('\n\n');
        buffer = frames.pop() ?? '';

        for (const frame of frames) {
          const dataLine = frame
            .split('\n')
            .find((line) => line.startsWith('data:'));
          if (!dataLine) continue;

          const event = JSON.parse(dataLine.slice(5).trim()) as PlanStreamEvent;

          if(event.type==='error' && (event.code==='NO_PLACES_FOUND'||event.message.includes('Location services are unreachable'))){
            viaBrowser.current=true
            await planLocally()
            return
          }
          receive(event)
        }
      }
      if(!complete)throw new Error('The planning connection closed. Please retry.')
    } catch (err) {
      if (!controller.signal.aborted && !viaBrowser.current && err instanceof TypeError && !complete){
        viaBrowser.current=true
        try{await planLocally();return}catch(fallbackError){err=fallbackError}
      }
      if (!controller.signal.aborted && (err as Error)?.name !== 'AbortError') {
        setErrorState({
          code: 'NETWORK_ERROR',
          message: err instanceof Error ? err.message : 'Unable to reach planner.',
          suggestions: ['Check your connection and retry'],
        });
        setSpiritMood('idle');
      }
    } finally {
      if (abortRef.current === controller) setIsPlanning(false);
    }
  }, []);

  const resolveAmbiguity = useCallback(
    async (candidate: AreaCandidate) => {
      if (!clarifyState) return;
      const nextInput: PlanRequestInput = {
        ...clarifyState.originalInput,
        selectedArea: candidate,
      };
      setClarifyState(null);
      await submitPlan(nextInput);
    },
    [clarifyState, submitPlan]
  );

  const requestRedrift = useCallback(
    async (options: {
      trigger: RedriftTrigger;
      instruction?: string;
      delayMinutes?: number;
      newBudget?: number;
      targetStopId?: string;
      replacementPlaceId?: string;
      completedStopIds?: string[];
    }) => {
      if (!plan) return null;
      setIsRedrifting(true);
      setErrorState(null);
      setSpiritMood('thinking');

      try {
        if(plan.browserLookup){
          const {computeRedriftProposal}=await import('@/lib/agent/redrift')
          const proposal=await computeRedriftProposal({plan,...options})
          setRedriftProposal(proposal)
          setSpiritMood(proposal.spirit.mood)
          return proposal
        }
        const res = await fetch('/api/redrift', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            plan,
            lockedStopIds: plan.stops.filter((s) => s.locked).map((s) => s.id),
            ...options,
          }),
        });
        const data = (await res.json()) as { proposal?: RedriftProposal; error?: string };
        if (!res.ok || !data.proposal) {
          throw new Error(data.error || 'Could not calculate Re-Drift revision');
        }
        setRedriftProposal(data.proposal);
        setSpiritMood(data.proposal.spirit.mood);
        return data.proposal;
      } catch (err) {
        setErrorState({
          code: 'REDRIFT_ERROR',
          message: err instanceof Error ? err.message : 'Re-Drift failed',
          suggestions: ['Try again'],
        });
        setSpiritMood(plan.spirit.mood);
        return null;
      } finally {
        setIsRedrifting(false);
      }
    },
    [plan]
  );

  const acceptRedrift = useCallback(() => {
    if (!plan || !redriftProposal) return;
    setPreviousPlan(plan);
    setPlan(redriftProposal.candidatePlan);
    setSpiritMood(redriftProposal.candidatePlan.spirit.mood);
    setRedriftProposal(null);
  }, [plan, redriftProposal]);

  const rejectRedrift = useCallback(() => {
    setRedriftProposal(null);
    if (plan) setSpiritMood(plan.spirit.mood);
  }, [plan]);

  const undoLastChange = useCallback(() => {
    if (!previousPlan) return;
    setPlan(previousPlan);
    setSpiritMood(previousPlan.spirit.mood);
    setPreviousPlan(null);
  }, [previousPlan]);

  const toggleLockStop = useCallback((stopId: string) => {
    setPlan((curr) => {
      if (!curr) return curr;
      return {
        ...curr,
        stops: curr.stops.map((s) => (s.id === stopId ? { ...s, locked: !s.locked } : s)),
      };
    });
  }, []);

  const fetchStopAlternatives = useCallback(
    async (targetStopId: string, requireIndoor = false): Promise<StopAlternativeOption[]> => {
      if (!plan) return [];
      const res = await fetch('/api/places/alternatives', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ plan, targetStopId, requireIndoor, limit: 6 }),
      });
      if (!res.ok) return [];
      const data = (await res.json()) as { alternatives?: StopAlternativeOption[] };
      return data.alternatives ?? [];
    },
    [plan]
  );

  const saveCurrentPlan = useCallback(() => {
    if (!plan) return;
    setSavedPlans(savePlanSnapshot(plan));
  }, [plan]);

  const loadSavedPlan = useCallback((planId: string) => {
    const entry = listSavedPlans().find((e) => e.plan.id === planId);
    if (!entry) return;
    setPlan(entry.plan);
    setPreviousPlan(null);
    setRedriftProposal(null);
    setClarifyState(null);
    setErrorState(null);
    setSpiritMood(entry.plan.spirit.mood);
  }, []);

  const deleteSavedPlan = useCallback((planId: string) => {
    setSavedPlans(removeSavedPlan(planId));
  }, []);

  const downloadIcs = useCallback(async () => {
    if (!plan) return;
    const res = await fetch('/api/export/ics', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ plan }),
    });
    if (!res.ok) throw new Error('Calendar export failed.');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `waydrift-${plan.area.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.ics`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }, [plan]);

  const speakNote=useCallback((text?:string,moodOverride?:SpiritMood)=>play(text||plan?.spirit.headlineNote||plan?.spirit.spokenSummary||'',moodOverride??plan?.spirit.mood??spiritMood),[plan,play,spiritMood])

  const resetToHome = useCallback(() => {
    stopSpeaking();
    cancelPlan();
    setPlan(null);
    setPreviousPlan(null);
    setRedriftProposal(null);
    setClarifyState(null);
    setErrorState(null);
    setTraceSteps([]);
    setSpiritMood('idle');
  }, [cancelPlan, stopSpeaking]);

  return {
    // State
    plan,
    previousPlan,
    isPlanning,
    isRedrifting,
    statusMessage,
    spiritMood,
    traceSteps,
    clarifyState,
    redriftProposal,
    errorState,
    savedPlans,
    isSpeaking,voiceStatus,spokenText,dialogueKey,
    // Actions
    submitPlan,
    cancelPlan,
    resolveAmbiguity,
    requestRedrift,
    acceptRedrift,
    rejectRedrift,
    undoLastChange,
    toggleLockStop,
    fetchStopAlternatives,
    saveCurrentPlan,
    loadSavedPlan,
    deleteSavedPlan,
    downloadIcs,
    speakNote,
    stopSpeaking,
    resetToHome,
  };
}
