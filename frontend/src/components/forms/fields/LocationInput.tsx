"use client";
import { Control, Controller } from "react-hook-form";
import {
  ForwardRefExoticComponent,
  RefAttributes,
  useState,
  useEffect,
} from "react";
import { LucideProps, Crosshair } from "lucide-react";
import { Button } from "@/components/Button";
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

export function LocationInput({
  control,
  name,
  label,
  height = "300px",
}: LocationInputProps) {
  const [loading, setLoading] = useState(false);

  const detectLocation = (onChange: (val: [number, number]) => void) => {
    if (!navigator.geolocation) {
      alert("مرورگر شما از موقعیت مکانی پشتیبانی نمی‌کند");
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
        alert("دریافت موقعیت مکانی ناموفق بود");
        setLoading(false);
      }
    );
  };

  return (
    <Controller
      name={name}
      control={control}
      render={({ field, fieldState }) => {
        const value: [number, number] | undefined = field.value;

        return (
          <div className="flex flex-col space-y-2">
            {label && (
              <label className="text-sm font-medium text-stone-700 dark:text-stone-300">
                {label}
              </label>
            )}

            <div className="relative overflow-hidden rounded-2xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 shadow-sm [&_.leaflet-control-attribution]:text-stone-500 dark:[&_.leaflet-control-attribution]:text-stone-400">
              <MapContainer
                center={value || [35.6892, 51.389]} // پیشفرض تهران
                zoom={13}
                style={{ height, width: "100%" }}
              >
                <TileLayer
                  url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                  attribution="&copy; OpenStreetMap"
                />
                <LocationSelector value={value} onChange={field.onChange} />
                <MapUpdater coords={value} />
              </MapContainer>
            </div>

            <Button
              type="button"
              size="sm"
              onClick={() => detectLocation(field.onChange)}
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

            {fieldState.error && (
              <p className="text-red-500 text-sm">{fieldState.error.message}</p>
            )}
          </div>
        );
      }}
    />
  );
}
