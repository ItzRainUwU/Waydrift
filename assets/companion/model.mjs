import * as T from 'three';
const {sin,cos,sqrt,abs,PI}=Math,tau=2*PI;
const {lerp:mix,smoothstep:smooth}=T.MathUtils;
const tint=(a,b,t)=>new T.Color(a).lerp(new T.Color(b),t);
function group(parent,name,x=0,y=0,z=0){
  const g=new T.Group();g.name=name;g.position.set(x,y,z);parent?.add(g);return g;
}
function add(parent,name,geo,material,x=0,y=0,z=0){
  const m=new T.Mesh(geo,material);m.name=name;m.position.set(x,y,z);parent.add(m);return m;
}
const matte=(color,opts={})=>new T.MeshStandardMaterial({color,roughness:.79,...opts});
const lit=(color)=>new T.MeshBasicMaterial({color,vertexColors:color===0xffffff});
function oval(parent,name,mat,pos,scale){
  const m=add(parent,name,new T.SphereGeometry(1,32,20),mat,...pos);
  m.scale.set(...scale);return m;
}

// Parametric surface. Wrap the first coordinate to avoid seams.
function surface(cols,rows,sample,reverse=false,loop=true){
  const p=[],c=[],idx=[],stride=loop?cols:cols+1;
  for(let i=0;i<=rows;i++)for(let j=0;j<stride;j++){
    const [x,y,z,color]=sample(j/cols,i/rows);
    p.push(x,y,z);c.push(color.r,color.g,color.b);
    if(i===rows||j===cols)continue;
    const a=i*stride+j,b=i*stride+(j+1)%stride;
    idx.push(a,b,a+stride,b,b+stride,a+stride);
  }
  if(reverse)idx.reverse();
  const geo=new T.BufferGeometry();
  geo.setIndex(idx);geo.setAttribute('position',new T.Float32BufferAttribute(p,3));
  geo.setAttribute('color',new T.Float32BufferAttribute(c,3));
  geo.computeVertexNormals();
  const normals=geo.attributes.normal;
  for(let i=0;i<normals.count;i++){
    if(new T.Vector3().fromBufferAttribute(normals,i).lengthSq()<.01){
      if(loop&&rows!==44)normals.setXYZ(i,0,i<stride?-1:1,0);
      else normals.setXYZ(i,0,0,1);
    }
  }
  return geo;
}
const lensZ=(x,y)=>.841-.403*x*x-.412*(y-.21)**2;
function shell(head){
  function profile(y){
    if(y>=.18)return sqrt(Math.max(0,1-(y-.18)**2));
    if(y< -1.246)return sqrt(Math.max(0,.104**2-(y+1.176)**2));
    const t=(.18-y)/1.426;
    return 1-t*t*(1.45-.527*t);
  }
  const horizon=(a,i)=>{
    if(i===0)return -1.28;
    if(i===1)return -.652+.055*sin(a*5+.2)+.014*cos(7*a-.8);
    if(i===2)return -.458-.077*sin(4*a+.62)+.019*cos(7*a-.35);
    return 1.18;
  };
  const coats=[['#95595a','#a66366'],['#bd6c66','#d17a69'],['#f39168','#ffb16f']];
  coats.forEach(([bottom,top],i)=>{
    const geo=surface(160,[36,12,104][i],(u,v)=>{
      const a=(u-.5)*tau;
      const y=mix(horizon(a,i),horizon(a,i+1),i===2?sin(v*PI/2):i===0?v*v:v);
      const r=profile(y),x=r*sin(a);let z=r*cos(a)*.87;
      const col=tint(bottom,top,smooth(v,0,1));
      if(i===2){
        col.lerp(new T.Color('#f89177'),smooth(y,.50,1.2)*.94);
        if(z>0){
          const b=(y-.283)/.50;
          const d=(abs(x/(.739*(1-.092*b)))**(2/.79)+abs(b)**(2/.79))**(.79/2);
          // Roll the shell into the recessed superellipse around the face.
          z=mix(lensZ(x,y)-.042+.055*smooth(d,.964,1.083),z,smooth(d,1.04,1.42));
          col.lerp(new T.Color('#b44b2e'),.48*(1-smooth(d,.98,1.066)));
          col.lerp(new T.Color('#ffbc6f'),.26*(1-smooth(d,1.08,1.23)));
        }
      }
      return [x,y,z,col];
    });
    add(head,['Dusk','Foothills','Apricot'][i],geo,matte(0xffffff,{vertexColors:true}));
  });
  const lens=surface(128,44,(u,v)=>{
    const r=1-(1-v)**1.6,a=tau*u;
    const s=Math.sign(sin(a))*abs(sin(a))**.79*r;
    const x=.739*Math.sign(cos(a))*abs(cos(a))**.79*r*(1-.092*s),y=.283+.50*s;
    return [x,y,lensZ(x,y)-.048*smooth(r,.947,1),tint('#fff3d1','#ffc371',.69*r**4+.26*r**24)];
  },true);
  add(head,'Sunlight',lens,lit(0xffffff));
}

// Half-width, corner, curve and aperture. Identical topology for blending.
export const shapes={
  Smile:[.136,-.017,.047,.022], Ah:[.151,-.032,.016,.209],
  Ee:[.172,-.028,.055,.096], Oh:[.082,-.058,0,.169],
  Oo:[.062,-.065,0,.096], Closed:[.104,-.042,.01,.017],
  Concern:[.099,-.093,-.038,.024], Grin:[.176,-.026,.058,.188]
};
function mouth(head){
  const entries=Object.entries(shapes);
  for(const tongue of [false,true]){
    function meshFor([w,h,bend,gap]){
      return surface(48,8,(u,v)=>{
        const amount=smooth(gap,.025,.135),t=2*u-1;
        const s=tongue?t*.798:t;
        const depth=tongue?1-(1-v)*.397*sqrt(1-t*t)*amount:v;
        const x=s*w,k=sqrt(Math.max(0,1-s*s));
        const y=.214+h-bend*k*k-gap*k*(depth-.10);
        const col=tongue?tint('#f37c5d','#ffac85',v):tint('#8a372a','#ce5542',v);
        return [x,y,lensZ(x,y)+.007+(tongue?.002:0),col];
      },true,false);
    }
    const base=meshFor(entries[0][1]);
    base.morphAttributes.position=entries.slice(1).map(([name,params])=>{
      const attr=meshFor(params).attributes.position;attr.name=name;return attr;
    });
    add(head,tongue?'Tongue':'Mouth',base,lit(0xffffff));
  }
}
function features(head){
  const ink=matte('#593831',{roughness:.5}), cream=lit('#fff3d8');
  for(const side of [-1,1]){
    const id=side<0?'L':'R', x=side*.346,y=.254;
    const eye=group(head,'Eye'+id,x,y,lensZ(x,y));
    eye.rotation.y=side*.232;
    oval(eye,'Pupil'+id,ink,[0,0,0],[.10,.147,.03]);
    oval(eye,'Gleam'+id,cream,[.026,.054,.029],[.025,.033,.006]);
    const brow=group(head,'Brow'+id,x,.495,lensZ(x,.495)+.009);
    brow.rotation.y=.23*side;
    const path=new T.CatmullRomCurve3([-1,-.5,0,.5,1].map(t=>new T.Vector3(.073*t,.028-.031*t*t-.009*t*side,0)));
    add(brow,'Arc'+id,new T.TubeGeometry(path,22,.016,10,false),ink);
    for(const end of [0,1])oval(brow,'End'+id+end,ink,path.getPoint(end).toArray(),[.016,.016,.016]);
  }
  mouth(head);
  const rays=group(head,'Chime',1.025,.791,.02);
  for(let i=0;i<3;i++){
    const a=.18+i*.46;
    const tick=add(rays,'Ray'+i,new T.CapsuleGeometry(.037,i===1?.238:.157,6,16),matte('#f68a4a'),
      .356*cos(a)-.20,.356*sin(a)-.20,0);
    tick.rotation.z=a-PI/2;
  }
}

export function createSpirit(){
  const root=group(null,'Waydrift'),float=group(root,'Float'),head=group(float,'Head');
  shell(head);features(head);
  const orbit=group(float,'Orbit',0,-.565);
  orbit.rotation.set(.203,0,-.263,'ZXY');
  const ribbon=surface(160,8,(u,v)=>{
    const a=u*tau,r=1.065+.178*v;
    return [r*sin(a),0,r*cos(a),tint('#ffd697','#fff9d9',smooth(v,.64,.94))];
  });
  const glow=lit(0xffffff);glow.side=T.DoubleSide;
  add(orbit,'Ribbon',ribbon,glow);
  const rim=add(orbit,'Light',new T.TorusGeometry(1.24,.011,8,144),lit('#fffbe4'));
  rim.rotation.x=PI/2;
  const spin=group(orbit,'Spin');
  oval(spin,'Spark',lit('#fffbea'),[1.19,0,0],[.032,.024,.032]);
  return root;
}
