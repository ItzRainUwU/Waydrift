'use client';

import { useEffect, useState } from 'react';
import { fileName, venuePhotos, type Photo, type Venue } from '@/lib/apis/photos';
import { getCategoryFallbackAsset } from '@/lib/geo/externalLinks';

export function useVenuePhotos(venues: Venue[], active = true) {
  const [photos, setPhotos] = useState<Record<string, Photo>>({});
  useEffect(() => {
    if (!active || !venues.length) return;
    let current = true;
    const timer = setTimeout(
      () =>
        void venuePhotos(venues, (items) => {
          if (current) setPhotos(items);
        }),
      180
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [venues, active]);
  return photos;
}

export function VenueImage({
  venue,
  photo,
  detail = false,
}: {
  venue: Venue;
  photo?: Photo;
  detail?: boolean;
}) {
  const [failed, setFailed] = useState('');
  const src = photo?.url || venue.imageUrl;
  useEffect(() => {
    if (src && failed && failed !== src) setFailed('');
  }, [src, failed]);

  const file = src && failed !== src && (photo?.file || fileName(src));
  const title = file
    ? 'Wikimedia Commons · ' + (photo?.credit || file)
    : 'Category illustration';

  return (
    <>
      <img
        src={file ? src : getCategoryFallbackAsset(venue.category)}
        alt={detail ? venue.name : ''}
        data-illustration={!file || undefined}
        title={title}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => {
          if (file && src) setFailed(src);
        }}
      />
      {detail && (
        <small className="photoCredit">
          {file ? (
            <>
              <a
                href={
                  'https://commons.wikimedia.org/wiki/File:' +
                  encodeURIComponent(file.replace(/ /g, '_'))
                }
                target="_blank"
                rel="noreferrer"
              >
                Photo · {photo?.credit || 'Wikimedia Commons · source and license'} ↗
              </a>
              {photo?.licenseUrl && (
                <>
                  {' '}
                  ·{' '}
                  <a href={photo.licenseUrl} target="_blank" rel="noreferrer">
                    License
                  </a>
                </>
              )}
            </>
          ) : (
            'Category illustration (venue photo unverified)'
          )}
        </small>
      )}
    </>
  );
}
