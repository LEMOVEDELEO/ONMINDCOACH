"use client";

import { useEffect, useMemo, useState } from "react";
import { supabase } from "../../../lib/supabase";
import { useParams, useRouter } from "next/navigation";

type Cycle = "endurance" | "volume" | "force";

const CYCLES: Record<Cycle, { label: string; pct: number }> = {
  endurance: { label: "Endurance", pct: 0.62 },
  volume: { label: "Volume", pct: 0.70 },
  force: { label: "Force", pct: 0.80 },
};

const CATEGORIES = ["Upper", "Bras", "Epaules", "Lower", "Autres"] as const;
type Category = (typeof CATEGORIES)[number];

const CATEGORY_LABEL: Record<Category, string> = {
  Upper: "UPPER",
  Bras: "BRAS",
  Epaules: "ÉPAULES",
  Lower: "LOWER",
  Autres: "AUTRES",
};

type Athlete = { id: string; first_name: string; last_name: string };
type Exercise = { id: string; name: string; category: Category };

type RecordRow = {
  last_weight: number;
  last_reps: number;
  estimated_1rm: number;
  cycle_load: number;
};

function estimate1RM(weight: number, reps: number) {
  if (!weight || !reps) return 0;
  return weight * (1 + reps / 30);
}

function roundDown25(x: number) {
  return Math.floor(x / 2.5) * 2.5;
}

function round2(x: number) {
  return Math.round(x * 100) / 100;
}

export default function AthletePage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const athleteId = params.id;

  const [cycle, setCycle] = useState<Cycle>("volume");
  const [athlete, setAthlete] = useState<Athlete | null>(null);

  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [records, setRecords] = useState<Record<string, RecordRow>>({});
  const [loading, setLoading] = useState(true);

  const [newExerciseName, setNewExerciseName] = useState("");
  const [newExerciseCategory, setNewExerciseCategory] = useState<Category>("Autres");

  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const pct = CYCLES[cycle].pct;

  useEffect(() => {
    (async () => {
      const { data } = await supabase.auth.getSession();
      if (!data.session) router.push("/");
    })();
  }, [router]);

  async function loadAll() {
    setLoading(true);
    setErrorMsg(null);

    const [athRes, exRes, recRes] = await Promise.all([
      supabase.from("athletes").select("id, first_name, last_name").eq("id", athleteId).single(),
      supabase.from("exercises").select("id, name, category").order("category").order("name"),
      supabase.from("athlete_records").select("exercise_id, last_weight, last_reps, estimated_1rm").eq("athlete_id", athleteId),
    ]);

    if (athRes.error) setErrorMsg(athRes.error.message);
    if (exRes.error) setErrorMsg(exRes.error.message);
    if (recRes.error) setErrorMsg(recRes.error.message);

    if (athRes.data) setAthlete(athRes.data as Athlete);
    if (exRes.data) setExercises(exRes.data as Exercise[]);

    const map: Record<string, RecordRow> = {};
    (recRes.data as any[] | null)?.forEach((r) => {
      const est = Number(r.estimated_1rm ?? 0);
      map[r.exercise_id] = {
        last_weight: Number(r.last_weight ?? 0),
        last_reps: Number(r.last_reps ?? 0),
        estimated_1rm: est,
        cycle_load: est ? roundDown25(est * pct) : 0,
      };
    });

    setRecords(map);
    setLoading(false);
  }

  useEffect(() => {
    if (!athleteId) return;
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [athleteId]);

  useEffect(() => {
    setRecords((prev) => {
      const next: Record<string, RecordRow> = {};
      Object.keys(prev).forEach((k) => {
        const r = prev[k];
        const est = r.estimated_1rm || estimate1RM(r.last_weight, r.last_reps);
        next[k] = {
          ...r,
          estimated_1rm: est,
          cycle_load: est ? roundDown25(est * pct) : 0,
        };
      });
      return next;
    });
  }, [cycle, pct]);

  function getRow(id: string): RecordRow {
    return (
      records[id] || {
        last_weight: 0,
        last_reps: 0,
        estimated_1rm: 0,
        cycle_load: 0,
      }
    );
  }

  async function addExercise(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);

    const name = newExerciseName.trim();
    if (!name) return;

    const { data, error } = await supabase
      .from("exercises")
      .insert({ name, category: newExerciseCategory })
      .select("id, name, category")
      .single();

    if (error) {
      setErrorMsg(`Ajout exercice: ${error.message}`);
      return;
    }

    setExercises((prev) => [...prev, data as Exercise].sort((a, b) => {
      const c = (a.category || "").localeCompare(b.category || "");
      if (c !== 0) return c;
      return (a.name || "").localeCompare(b.name || "");
    }));

    setNewExerciseName("");
    setNewExerciseCategory("Autres");
  }

  async function deleteExercise(id: string) {
    const confirmDelete = confirm("Supprimer cet exercice définitivement ?");
    if (!confirmDelete) return;

    setErrorMsg(null);
    const { error } = await supabase.from("exercises").delete().eq("id", id);

    if (error) {
      setErrorMsg(`Suppression exercice: ${error.message}`);
      return;
    }

    setExercises((prev) => prev.filter((e) => e.id !== id));
    setRecords((prev) => {
      const copy = { ...prev };
      delete copy[id];
      return copy;
    });
  }

  function updateInputs(id: string, weight: number, reps: number) {
    const w = Number.isFinite(weight) ? weight : 0;
    const r = Number.isFinite(reps) ? reps : 0;

    const est = estimate1RM(w, r);
    const cycleLoad = est ? roundDown25(est * pct) : 0;

    setRecords((prev) => ({
      ...prev,
      [id]: {
        last_weight: w,
        last_reps: r,
        estimated_1rm: est,
        cycle_load: cycleLoad,
      },
    }));
  }

  async function saveRecord(id: string) {
    setErrorMsg(null);
    const row = getRow(id);

    const { error } = await supabase.from("athlete_records").upsert({
      athlete_id: athleteId,
      exercise_id: id,
      last_weight: row.last_weight,
      last_reps: row.last_reps,
      estimated_1rm: row.estimated_1rm,
      updated_at: new Date().toISOString(),
    });

    if (error) setErrorMsg(`Save: ${error.message}`);
  }

  function adjustCycle(id: string, delta: number) {
    const row = getRow(id);

    if (!row.last_reps || row.last_reps <= 0) {
      alert("Renseigne d'abord les reps (échec).");
      return;
    }

    const newCycle = Math.max(0, row.cycle_load + delta);

    // On remonte à un weight cohérent pour que 1RM & cycle restent cohérents
    const newWeight = newCycle / pct / (1 + row.last_reps / 30);

    updateInputs(id, round2(newWeight), row.last_reps);
  }

  const title = useMemo(() => {
    if (!athlete) return "Fiche athlète";
    return `${athlete.first_name} ${athlete.last_name}`;
  }, [athlete]);

  let lastCategory: Category | null = null;

  return (
    <main className="p-6 max-w-6xl mx-auto">
      <div className="flex items-start justify-between gap-4">
        <div>
          <button className="text-sm underline text-gray-600" onClick={() => router.push("/dashboard")}>
            ← Retour dashboard
          </button>
          <h1 className="text-2xl font-semibold mt-2">{title}</h1>
        </div>

        <div className="flex gap-2">
          {(["endurance", "volume", "force"] as Cycle[]).map((c) => (
            <button
              key={c}
              onClick={() => setCycle(c)}
              className={`px-4 py-2 rounded-xl border text-sm ${
                cycle === c ? "bg-black text-white border-black" : "bg-white hover:bg-gray-50"
              }`}
            >
              {CYCLES[c].label}
            </button>
          ))}
        </div>
      </div>

      {errorMsg && (
        <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {errorMsg}
        </div>
      )}

      <div className="mt-6 rounded-2xl border p-4">
        <form onSubmit={addExercise} className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <input
            className="border rounded-xl p-3 flex-1"
            placeholder="Nouvel exercice (ex: Squat)"
            value={newExerciseName}
            onChange={(e) => setNewExerciseName(e.target.value)}
          />

          <select
            className="border rounded-xl p-3 sm:w-40"
            value={newExerciseCategory}
            onChange={(e) => setNewExerciseCategory(e.target.value as Category)}
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>

          <button type="submit" className="bg-black text-white px-5 py-3 rounded-xl">
            Ajouter
          </button>
        </form>
      </div>

      <div className="mt-6 rounded-2xl border overflow-hidden">
        <div className="p-3 text-sm text-gray-500 border-b">
          {loading ? "Chargement..." : `${exercises.length} exercice(s)`}
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead className="bg-gray-50 text-gray-600">
              <tr>
                <th className="text-left p-3">Exercice</th>
                <th className="text-left p-3 w-28">Poids</th>
                <th className="text-left p-3 w-20">Reps</th>
                <th className="text-left p-3 w-28">1RM</th>
                <th className="text-left p-3 w-36">Charge cycle</th>
                <th className="text-left p-3 w-28">Ajuster</th>
                <th className="text-left p-3 w-40">Actions</th>
              </tr>
            </thead>

            <tbody className="divide-y">
              {exercises.map((ex) => {
                const row = getRow(ex.id);
                const showHeader = lastCategory !== ex.category;
                lastCategory = ex.category;

                return (
                  <FragmentRow
                    key={ex.id}
                    showHeader={showHeader}
                    headerLabel={CATEGORY_LABEL[ex.category]}
                    exName={ex.name}
                    weight={row.last_weight}
                    reps={row.last_reps}
                    est1rm={row.estimated_1rm}
                    cycleLoad={row.cycle_load}
                    onWeight={(v) => updateInputs(ex.id, v, row.last_reps)}
                    onReps={(v) => updateInputs(ex.id, row.last_weight, v)}
                    onMinus={() => adjustCycle(ex.id, -2.5)}
                    onPlus={() => adjustCycle(ex.id, 2.5)}
                    onSave={() => saveRecord(ex.id)}
                    onDelete={() => deleteExercise(ex.id)}
                  />
                );
              })}

              {!loading && exercises.length === 0 && (
                <tr>
                  <td colSpan={7} className="p-6 text-gray-500">
                    Ajoute ton premier exercice, puis renseigne poids + reps à l’échec.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="p-3 text-xs text-gray-500 border-t">
          Charge cycle = % du 1RM estimé, arrondie au 2,5 du dessous. +/− ajuste la charge cycle.
        </div>
      </div>
    </main>
  );
}

function FragmentRow(props: {
  showHeader: boolean;
  headerLabel: string;
  exName: string;
  weight: number;
  reps: number;
  est1rm: number;
  cycleLoad: number;
  onWeight: (v: number) => void;
  onReps: (v: number) => void;
  onMinus: () => void;
  onPlus: () => void;
  onSave: () => void;
  onDelete: () => void;
}) {
  return (
    <>
      {props.showHeader && (
        <tr>
          <td colSpan={7} className="bg-black text-white p-2 font-bold">
            {props.headerLabel}
          </td>
        </tr>
      )}

      <tr className="align-middle">
        <td className="p-3 font-medium whitespace-nowrap">{props.exName}</td>

        <td className="p-3">
          <input
            className="w-24 rounded-lg border p-2"
            inputMode="decimal"
            value={props.weight || ""}
            onChange={(e) => props.onWeight(Number(String(e.target.value).replace(",", ".")))}
          />
        </td>

        <td className="p-3">
          <input
            className="w-16 rounded-lg border p-2"
            inputMode="numeric"
            value={props.reps || ""}
            onChange={(e) => props.onReps(Number(e.target.value))}
          />
        </td>

        <td className="p-3 whitespace-nowrap">{props.est1rm ? `${round2(props.est1rm)} kg` : "—"}</td>

        <td className="p-3 font-bold whitespace-nowrap">{props.cycleLoad ? `${props.cycleLoad} kg` : "—"}</td>

        <td className="p-3">
          <div className="flex gap-2">
            <button className="h-9 w-9 rounded-lg border hover:bg-gray-50" onClick={props.onMinus} type="button">
              −
            </button>
            <button className="h-9 w-9 rounded-lg border hover:bg-gray-50" onClick={props.onPlus} type="button">
              +
            </button>
          </div>
        </td>

        <td className="p-3">
          <div className="flex items-center gap-2">
            <button
              onClick={props.onSave}
              className="rounded-xl bg-black text-white px-4 py-2"
              type="button"
            >
              Save
            </button>

            <button onClick={props.onDelete} className="rounded-xl border px-3 py-2" type="button">
              🗑
            </button>
          </div>
        </td>
      </tr>
    </>
  );
}
