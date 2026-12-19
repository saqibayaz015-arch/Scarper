'use client';

import { useEffect, useMemo, useRef } from 'react';
import {
  AdvancedMarker,
  APIProvider,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useAdvancedMarkerRef,
  useMap,
} from '@vis.gl/react-google-maps';
import { ExternalLink, Globe, Phone, Star } from 'lucide-react';
import { safeExternalHref } from '@/lib/client-utils';
import {
  LOCATION_CATEGORY_MAP,
  type LocationBusinessRow,
} from '@/lib/location-types';

const MAPS_ATTRIBUTION_IDS = ['gmp_mcp_codeassist_v1_aistudio'];
const DEFAULT_CENTER = { lat: 20, lng: 0 };

interface LocationMapViewProps {
  apiKey: string;
  places: LocationBusinessRow[];
  selectedPlaceId: string | null;
  onSelectPlace: (placeId: string | null) => void;
}

interface PlaceMarkerItemProps {
  place: LocationBusinessRow;
  isSelected: boolean;
  onSelect: (placeId: string) => void;
  onClose: () => void;
}

function PlaceMarkerItem({ place, isSelected, onSelect, onClose }: PlaceMarkerItemProps) {
  const [markerRef, marker] = useAdvancedMarkerRef();
  if (!place.location) return null;

  const cfg = LOCATION_CATEGORY_MAP[place.category];

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: place.location.lat, lng: place.location.lng }}
        title={place.displayName}
        zIndex={isSelected ? 50 : 1}
        onClick={() => onSelect(place.id)}
      >
        <Pin
          background={cfg.pinBackground}
          borderColor={cfg.pinBorder}
          glyphColor="#ffffff"
          scale={isSelected ? 1.2 : 0.95}
        />
      </AdvancedMarker>

      {isSelected && marker && (
        <InfoWindow anchor={marker} maxWidth={270} onCloseClick={onClose}>
          <div className="space-y-1.5 pr-1 text-slate-900">
            <div className="text-[11px] font-medium text-slate-500">
              {place.categoryLabel}
              {place.rating !== null && (
                <span className="ml-1.5 inline-flex items-center gap-0.5 text-amber-700 tabular-nums">
                  <Star className="h-3 w-3 fill-amber-500 text-amber-500" aria-hidden="true" />
                  {place.rating.toFixed(1)}
                  {place.userRatingCount !== null ? ` (${place.userRatingCount})` : ''}
                </span>
              )}
            </div>
            <div className="text-sm font-semibold leading-snug text-slate-900">
              {place.displayName}
            </div>
            {place.formattedAddress && (
              <p className="text-xs leading-relaxed text-slate-600">{place.formattedAddress}</p>
            )}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-xs">
              {place.phone && (
                <a
                  href={safeExternalHref(`tel:${place.phone}`)}
                  className="inline-flex items-center gap-1 font-mono text-slate-700 hover:text-blue-700 hover:underline"
                >
                  <Phone className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>{place.phone}</span>
                </a>
              )}
              {place.websiteUri && (
                <a
                  href={safeExternalHref(place.websiteUri)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-blue-700 hover:underline"
                >
                  <Globe className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>Website</span>
                </a>
              )}
              {place.googleMapsUri && (
                <a
                  href={safeExternalHref(place.googleMapsUri)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900 hover:underline"
                >
                  <span>Maps</span>
                  <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                </a>
              )}
            </div>
          </div>
        </InfoWindow>
      )}
    </>
  );
}

function MapViewportController({
  places,
  boundsKey,
  selectedLat,
  selectedLng,
}: {
  places: LocationBusinessRow[];
  boundsKey: string;
  selectedLat: number | null;
  selectedLng: number | null;
}) {
  const map = useMap();
  const placesRef = useRef(places);
  useEffect(() => {
    placesRef.current = places;
  });

  useEffect(() => {
    if (!map || !boundsKey) return;
    let cancelled = false;
    const current = placesRef.current.filter((p) => p.location !== null);
    if (current.length === 0) return;

    if (current.length === 1 && current[0].location) {
      map.setCenter(current[0].location);
      map.setZoom(14);
      return;
    }

    if (typeof google !== 'undefined' && google.maps?.importLibrary) {
      google.maps
        .importLibrary('core')
        .then((coreLib) => {
          if (cancelled) return;
          const { LatLngBounds } = coreLib as google.maps.CoreLibrary;
          const bounds = new LatLngBounds();
          for (const item of current) {
            if (item.location) bounds.extend(item.location);
          }
          map.fitBounds(bounds, { top: 44, right: 44, bottom: 44, left: 44 });
        })
        .catch(() => {
          // Keep current viewport if core library fails to load
        });
    }

    return () => {
      cancelled = true;
    };
  }, [map, boundsKey]);

  useEffect(() => {
    if (!map || selectedLat === null || selectedLng === null) return;
    map.panTo({ lat: selectedLat, lng: selectedLng });
  }, [map, selectedLat, selectedLng]);

  return null;
}

export function LocationMapView({
  apiKey,
  places,
  selectedPlaceId,
  onSelectPlace,
}: LocationMapViewProps) {
  const mappable = useMemo(() => places.filter((p) => p.location !== null), [places]);
  const boundsKey = useMemo(
    () =>
      mappable
        .map((p) => `${p.id}:${p.location!.lat.toFixed(5)},${p.location!.lng.toFixed(5)}`)
        .join('|'),
    [mappable]
  );

  const selectedPlace = useMemo(
    () => (selectedPlaceId ? mappable.find((p) => p.id === selectedPlaceId) ?? null : null),
    [mappable, selectedPlaceId]
  );

  const initialCenter = mappable[0]?.location ?? DEFAULT_CENTER;

  return (
    <div
      aria-label="Interactive Google Map of found businesses"
      className="h-[360px] w-full overflow-hidden rounded-lg border border-slate-200 bg-slate-100"
    >
      <APIProvider apiKey={apiKey} language="en" libraries={['marker']}>
        <GoogleMap
          mapId="DEMO_MAP_ID"
          defaultCenter={initialCenter}
          defaultZoom={mappable.length > 0 ? 12 : 2}
          gestureHandling="greedy"
          mapTypeControl={false}
          streetViewControl={false}
          fullscreenControl={true}
          internalUsageAttributionIds={MAPS_ATTRIBUTION_IDS}
          className="h-full w-full"
          onClick={() => onSelectPlace(null)}
        >
          <MapViewportController
            places={mappable}
            boundsKey={boundsKey}
            selectedLat={selectedPlace?.location?.lat ?? null}
            selectedLng={selectedPlace?.location?.lng ?? null}
          />
          {mappable.map((place) => (
            <PlaceMarkerItem
              key={place.id}
              place={place}
              isSelected={place.id === selectedPlaceId}
              onSelect={(id) => onSelectPlace(id)}
              onClose={() => onSelectPlace(null)}
            />
          ))}
        </GoogleMap>
      </APIProvider>
    </div>
  );
}
