import { useState } from "react";
import { useFetcher } from "react-router";
import { ClockIcon, MapPinIcon } from "@heroicons/react/24/outline";
import { Alert, Button } from "./ui";

export const MAX_MENU_HIGHLIGHTS = 280;

export interface RestaurantDetail {
  id: number;
  created_by: number;
  name: string;
  address: string | null;
  photo_url: string | null;
  google_maps_url: string | null;
  opening_hours: string | null;
  menu_highlights: string | null;
  suggested_by_name: string | null;
}

interface RestaurantDetailModalProps {
  restaurant: RestaurantDetail | null;
  canManage: boolean;
  onClose: () => void;
  onDelete: (restaurant: RestaurantDetail) => void;
}

function parseHours(raw: string | null): Array<{ day: string; hours: string }> | null {
  if (!raw) return null;
  try {
    const items = JSON.parse(raw);
    if (!Array.isArray(items)) return null;
    return items
      .map((entry: unknown) => {
        if (typeof entry !== "string") return null;
        const idx = entry.indexOf(":");
        if (idx === -1) return null;
        return {
          day: entry.slice(0, idx).trim(),
          hours: entry.slice(idx + 1).trim(),
        };
      })
      .filter((h): h is { day: string; hours: string } => h !== null);
  } catch {
    return null;
  }
}

export function RestaurantDetailModal({
  restaurant,
  canManage,
  onClose,
  onDelete,
}: RestaurantDetailModalProps) {
  const [editing, setEditing] = useState(false);
  const save = useFetcher<{ ok?: boolean; error?: string }>();
  if (!restaurant) return null;

  const highlights = restaurant.menu_highlights?.trim();
  const saving = save.state !== "idle";
  const showEditor = canManage && editing && (saving || !save.data?.ok);

  const hours = parseHours(restaurant.opening_hours);

  return (
    <div
      className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4"
      onClick={onClose}
    >
      <div
        className="bg-card rounded-lg max-w-2xl w-full max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {restaurant.photo_url && (
          <div className="w-full h-48 overflow-hidden rounded-t-lg">
            <img
              src={restaurant.photo_url}
              alt={restaurant.name}
              className="w-full h-full object-cover"
              onError={(e) => {
                (e.target as HTMLImageElement).parentElement!.style.display = "none";
              }}
            />
          </div>
        )}

        <div className="p-6">
          <div className="flex items-start justify-between gap-4 mb-4">
            <h3 className="text-xl font-semibold text-foreground">{restaurant.name}</h3>
            <button
              onClick={onClose}
              className="text-muted-foreground hover:text-foreground text-2xl leading-none"
              aria-label="Close"
            >
              ×
            </button>
          </div>

          <div className="space-y-4">
            {restaurant.address && (
              <div className="flex items-start gap-2 text-sm text-foreground">
                <MapPinIcon className="w-4 h-4 text-muted-foreground shrink-0 mt-0.5" />
                <span>{restaurant.address}</span>
              </div>
            )}

            {showEditor ? (
              <save.Form method="post" className="space-y-2">
                <input type="hidden" name="_action" value="update_menu_highlights" />
                <input type="hidden" name="restaurant_id" value={restaurant.id} />
                <label htmlFor="menu-highlights" className="block text-sm font-semibold">Menu highlights</label>
                <textarea
                  id="menu-highlights"
                  name="menu_highlights"
                  defaultValue={highlights}
                  rows={3}
                  readOnly={saving}
                  maxLength={MAX_MENU_HIGHLIGHTS}
                  aria-describedby="menu-hint"
                  className="w-full rounded-md border border-border bg-background p-3 text-foreground"
                />
                <p id="menu-hint" className="text-xs text-muted-foreground">
                  Up to {MAX_MENU_HIGHLIGHTS} characters. Leave blank to remove.
                </p>
                {!saving && save.data?.error && <Alert variant="error">{save.data.error}</Alert>}
                <div className="flex gap-3">
                  <Button size="sm" type="submit" disabled={saving}>{saving ? "Saving…" : "Save highlights"}</Button>
                  <Button size="sm" type="button" variant="ghost" disabled={saving} onClick={() => setEditing(false)}>Cancel</Button>
                </div>
              </save.Form>
            ) : highlights && (
              <section className="rounded-lg bg-muted/40 p-4">
                <h4 className="text-sm font-semibold text-foreground">Menu highlights</h4>
                <p className="mt-1 whitespace-pre-wrap wrap-anywhere text-sm text-foreground">{highlights}</p>
              </section>
            )}

            {hours && hours.length > 0 && (
              <div>
                <div className="flex items-center gap-2 text-sm font-medium text-foreground mb-2">
                  <ClockIcon className="w-4 h-4 text-muted-foreground" />
                  <span>Hours</span>
                </div>
                <div className="space-y-1 text-sm pl-6">
                  {hours.map((h, idx) => (
                    <div key={idx} className="flex justify-between gap-3">
                      <span className="font-medium text-foreground">{h.day}</span>
                      <span className="text-muted-foreground">{h.hours}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {restaurant.google_maps_url && (
              <div>
                <a
                  href={restaurant.google_maps_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sm text-accent hover:text-accent-strong hover:underline"
                >
                  View on Google Maps →
                </a>
              </div>
            )}

            {restaurant.suggested_by_name && (
              <p className="text-sm text-muted-foreground">
                Suggested by {restaurant.suggested_by_name}
              </p>
            )}
          </div>

          {canManage && !showEditor && (
            <div className="mt-6 pt-4 border-t border-border/30 flex flex-wrap justify-between gap-3">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  save.reset();
                  setEditing(true);
                }}
              >
                {highlights ? "Edit menu highlights" : "Add menu highlights"}
              </Button>
              <Button
                variant="danger"
                size="sm"
                onClick={() => onDelete(restaurant)}
              >
                Delete
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
