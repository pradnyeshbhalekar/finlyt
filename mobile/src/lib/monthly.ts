// Monthly things (recharge, Spotify, YouTube Premium): set aside from the budget each month and
// never counted against a day's or week's limit. Listed by hand; Finlyt also spots repeats and
// asks once. See backend services/monthly.py.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "./api";

export type MonthlyThing = {
  id: number;
  name: string;
  amount_paise: number;
  words: string[];
  category_id: number | null;
  day: number | null;
  on: boolean;
  paid_paise: number;
  left_paise: number;
};

export type MonthlyAskItem = {
  name: string;
  amount_paise: number;
  words: string[];
  category_id: number | null;
  day: number | null;
  last_on: string;
};

export type MonthlyOverview = { items: MonthlyThing[]; total_paise: number; left_paise: number; ask: MonthlyAskItem | null };

export type MonthlyFields = { name: string; amount_paise: number; words?: string[]; category_id?: number | null; day?: number | null };

export function useMonthly() {
  return useQuery({ queryKey: ["monthly"], queryFn: () => api<MonthlyOverview>("/api/monthly"), retry: false });
}

function useMonthlyChange<T>(fn: (arg: T) => Promise<MonthlyOverview>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (data) => {
      client.setQueryData(["monthly"], data);
      // What's set aside and today's spending change with them.
      void client.invalidateQueries({ queryKey: ["plan"] });
      void client.invalidateQueries({ queryKey: ["forecast"] });
    },
  });
}

export function useAddMonthly() {
  return useMonthlyChange((body: MonthlyFields) => api<MonthlyOverview>("/api/monthly", { method: "POST", body }));
}

export function useChangeMonthly() {
  return useMonthlyChange(({ id, ...patch }: Partial<MonthlyFields> & { id: number; on?: boolean }) =>
    api<MonthlyOverview>(`/api/monthly/${id}`, { method: "PATCH", body: patch }),
  );
}

export function useDeleteMonthly() {
  return useMonthlyChange((id: number) => api<MonthlyOverview>(`/api/monthly/${id}`, { method: "DELETE" }));
}

export function useAnswerMonthly() {
  return useMonthlyChange((body: MonthlyFields & { yes: boolean }) => api<MonthlyOverview>("/api/monthly/answer", { method: "POST", body }));
}
