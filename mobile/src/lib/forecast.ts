// The week ahead (GET/POST /api/plan/forecast): everyday spending for the check-in week and the
// extras mentioned in notes and chats, worked out by AI once a week and kept on the server.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "./api";

export type ForecastExtra = {
  what: string;
  /** Null when it was never said: the app asks, Finlyt doesn't guess. */
  amount_paise: number | null;
  day: string | null;
  said: string;
};

export type Forecast = {
  start: string;
  end: string;
  usual_paise: number;
  usual_reason: string;
  extras: ForecastExtra[];
  extras_paise: number;
  unknown_extras: number;
  total_paise: number;
  /** This week's day limits added up, and with the bigger days not chosen yet. */
  limits_paise: number;
  up_to_paise: number;
  over_paise: number | null;
  /** How much of what's over is everyday spending past the limits. */
  usual_over_paise: number | null;
  model: string | null;
  made_at: string;
};

export type ForecastState = {
  week_start: string;
  check_in_weekday: number;
  has_plan: boolean;
  forecast: Forecast | null;
};

export function useForecast() {
  // An older server has no forecast: the card just stays hidden.
  return useQuery({ queryKey: ["forecast"], queryFn: () => api<ForecastState>("/api/plan/forecast"), retry: false });
}

export function useMakeForecast() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => api<ForecastState>("/api/plan/forecast", { method: "POST" }),
    onSuccess: (data) => client.setQueryData(["forecast"], data),
  });
}
