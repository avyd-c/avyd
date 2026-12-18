"use client";
import { Control, Controller } from "react-hook-form";
import {
  ForwardRefExoticComponent,
  RefAttributes,
  useEffect,
  useId,
  useState,
} from "react";
import { LucideProps, Crosshair } from "lucide-react";
import { Button } from "@/components/Button";
import { notifyError } from "@/libs/toast";
import {
  AXIS_LABELS,
  Coordinate,
  CoordinateAxis,
  CoordinateDraft,
  DEFAULT_CENTER,
  draftFromCoordinate,
  mergeCoordinate,
  parseCoordinate,
  syncDraft,
} from "./location";
import {
  MapContainer,
  TileLayer,
  Marker,
  useMapEvents,
  useMap,
} from "react-leaflet";
import "leaflet/dist/leaflet.css";
import L from "leaflet";

interface LocationInputProps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  control: Control<any>;
  name: string;
  label?: string;
  height?: string;
  Icon?: ForwardRefExoticComponent<
    Omit<LucideProps, "ref"> & RefAttributes<SVGSVGElement>
  >;
}

const markerIcon = new L.Icon({
  iconUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png",
  shadowUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png",
  iconSize: [25, 41],
  iconAnchor: [12, 41],
});

function LocationSelector({
  value,
  onChange,
}: {
  value?: [number, number];
  onChange: (coords: [number, number]) => void;
}) {
  useMapEvents({
    click(e) {
      onChange([e.latlng.lat, e.latlng.lng]);
    },
  });

  return value && value.length == 2 ? (
    <Marker position={value} icon={markerIcon} />
  ) : null;
}

function MapUpdater({ coords }: { coords?: [number, number] }) {
  const map = useMap();

  useEffect(() => {
    if (coords && coords.length === 2) {
      map.setView(coords, 18);
    }
  }, [coords, map]);

  return null;
}

const coordinateInputClasses =
  "w-full py-2 px-3 rounded-xl border bg-white dark:bg-night-800 text-sm text-stone-900 dark:text-stone-100 transition motion-reduce:transition-none focus:outline-none focus:ring-2 focus:ring-ember-500";

const coordinateBorderClasses = (invalid: boolean) =>
  invalid ? "border-red-500" : "border-stone-300 dark:border-white/10";

interface LocationFieldProps {
  value?: Coordinate;
  onChange: (value: Coordinate | undefined) => void;
  error?: string;
  label?: string;
  height: string;
  loading: boolean;
  onDetect: (onChange: (value: Coordinate) => void) => void;
}

function LocationField({
  value,
  onChange,
  error,
  label,
  height,
  loading,
  onDetect,
}: LocationFieldProps) {
  const baseId = useId();
  const latId = `${baseId}-lat`;
  const lngId = `${baseId}-lng`;
  const [draft, setDraft] = useState<CoordinateDraft>(() =>
    draftFromCoordinate(value)
  );

  // A map click, a geolocation result or a form reset all land in `value`;
  // mirror them into the text boxes, leaving an in-progress edit alone.
  useEffect(() => {
    setDraft((current) => syncDraft(current, value));
  }, [value]);

  const applyPoint = (coords: Coordinate) => {
    setDraft(draftFromCoordinate(coords));
    onChange(coords);
  };

  const handleAxisChange = (axis: CoordinateAxis, raw: string) => {
    const next: CoordinateDraft = { ...draft, [axis]: raw };
    setDraft(next);

    // Emptying both boxes removes an optional location.
    if (next.lat.trim() === "" && next.lng.trim() === "") {
      onChange(undefined);
      return;
    }

    const merged = mergeCoordinate(value, axis, raw);
    if (merged.status === "valid") onChange(merged.value);
  };

  const lat = parseCoordinate(draft.lat, "lat");
  const lng = parseCoordinate(draft.lng, "lng");
  const latError = lat.status === "invalid" ? lat.message : undefined;
  const lngError = lng.status === "invalid" ? lng.message : undefined;

  return (
    <div className="flex flex-col space-y-2">
      {label && (
        <label
          htmlFor={latId}
          className="text-sm font-medium text-stone-700 dark:text-stone-300"
        >
          {label}
        </label>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="flex flex-col space-y-1">
          <label
            htmlFor={latId}
            className="text-xs font-medium text-stone-500 dark:text-stone-400"
          >
            {AXIS_LABELS.lat}
          </label>
          <input
            id={latId}
            dir="ltr"
            inputMode="decimal"
            value={draft.lat}
            onChange={(e) => handleAxisChange("lat", e.target.value)}
            placeholder="35.6892"
            aria-invalid={latError ? true : undefined}
            aria-describedby={latError ? `${latId}-error` : undefined}
            className={`${coordinateInputClasses} ${coordinateBorderClasses(
              !!latError
            )}`}
          />
          {latError && (
            <p id={`${latId}-error`} className="text-red-500 text-sm">
              {latError}
            </p>
          )}
        </div>

        <div className="flex flex-col space-y-1">
          <label
            htmlFor={lngId}
            className="text-xs font-medium text-stone-500 dark:text-stone-400"
          >
            {AXIS_LABELS.lng}
          </label>
          <input
            id={lngId}
            dir="ltr"
            inputMode="decimal"
            value={draft.lng}
            onChange={(e) => handleAxisChange("lng", e.target.value)}
            placeholder="51.389"
            aria-invalid={lngError ? true : undefined}
            aria-describedby={lngError ? `${lngId}-error` : undefined}
            className={`${coordinateInputClasses} ${coordinateBorderClasses(
              !!lngError
            )}`}
          />
          {lngError && (
            <p id={`${lngId}-error`} className="text-red-500 text-sm">
              {lngError}
            </p>
          )}
        </div>
      </div>

      <div className="relative overflow-hidden rounded-2xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 shadow-sm [&_.leaflet-control-attribution]:text-stone-500 dark:[&_.leaflet-control-attribution]:text-stone-400">
        <MapContainer
          center={value || DEFAULT_CENTER}
          zoom={13}
          style={{ height, width: "100%" }}
        >
          <TileLayer
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            attribution="&copy; OpenStreetMap"
          />
          <LocationSelector value={value} onChange={applyPoint} />
          <MapUpdater coords={value} />
        </MapContainer>
      </div>

      <Button
        type="button"
        size="sm"
        onClick={() => onDetect(applyPoint)}
        className="self-start gap-2"
      >
        {loading ? (
          "در حال دریافت..."
        ) : (
          <>
            <Crosshair size={16} />
            موقعیت فعلی من
          </>
        )}
      </Button>

      {error && <p className="text-red-500 text-sm">{error}</p>}
    </div>
  );
}

export function LocationInput({
  control,
  name,
  label,
  height = "300px",
}: LocationInputProps) {
  const [loading, setLoading] = useState(false);

  const detectLocation = (onChange: (val: Coordinate) => void) => {
    if (!navigator.geolocation) {
      notifyError("مرورگر شما از موقعیت مکانی پشتیبانی نمی‌کند");
      return;
    }

    setLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        onChange([latitude, longitude]);
        setLoading(false);
      },
      () => {
        notifyError("دریافت موقعیت مکانی ناموفق بود");
        setLoading(false);
      }
    );
  };

  return (
    <Controller
      name={name}
      control={control}
      render={({ field, fieldState }) => {
        const value: Coordinate | undefined = field.value;

        return (
          <LocationField
            value={value}
            onChange={field.onChange}
            error={fieldState.error?.message}
            label={label}
            height={height}
            loading={loading}
            onDetect={detectLocation}
          />
        );
      }}
    />
  );
}
