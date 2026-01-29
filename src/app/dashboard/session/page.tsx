"use client";

import { useEffect, useMemo, useState } from "react";
import { supabase } from "../../../lib/supabase";
import Link from "next/link";
import { useRouter } from "next/navigation";

type Cycle = "endurance" | "volume" | "force";
const CYCLES: Record<Cycle, { label: string; pct: number }> = {
  endurance: { label: "Endurance", pct: 0.62 },
  volume: { label: "Volume", pct: 0.70 },
  force: { label: "Force", pct: 0.80 },
};

type Athlete = { id: string; first_name: string; last_name: string };
type Exercise = { id: string; name: string; category?: string | null };

type RecordRow = {
  athlete_id: string;
  exercise_id: string;
  last_weight: number;
  last_reps: number;
  estimated_1rm: number;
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
function keyOf(athleteId: string, exerciseId: string) {
  return `${athleteId}__${exerciseId}`;
}

export default function SessionPage() {
  const router = useRouter();

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);

  const [athletes, setAthletes] = useState<Athlete[]>([]);
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [recordsMap, setRecordsMap] = useState<Record<string, RecordRow>>({});

  const [qAth, setQAth] = useState("");
  const [qEx, setQEx] = useState("");

  const [selectedAthletes, setSelectedAthletes] = useState<string[]>([]);
  const [selectedExercises, setSelectedExercises] = useState<string[]>([]);
  const [cycle, setCycle] = useState<Cycle>("volume");

  // SessionLoads = charges de séance éditables (par cellule)
  const [sessionLoads, setSessionLoads] = useState<Record<string, number>>({});

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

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
      supabase.from("athletes").select("id, first_name, last_name").order("last_name"),
      supabase.from("exercises").select("id, name, category").order("category").order("name"),
      supabase.from("athlete_records").select("athlete_id, exercise_id, last_weight, last_reps, estimated_1rm"),
    ]);

    if (athRes.error) setErrorMsg(athRes.error.message);
    if (exRes.error) setErrorMsg(exRes.error.message);
    if (recRes.error) setErrorMsg(recRes.error.message);

    setAthletes((athRes.data as Athlete[]) || []);
    setExercises((exRes.data as Exercise[]) || []);

    const map: Record<string, RecordRow> = {};
    (recRes.data as any[] | null)?.forEach((r) => {
      map[keyOf(r.athlete_id, r.exercise_id)] = {
        athlete_id: r.athlete_id,
        exercise_id: r.exercise_id,
        last_weight: Number(r.last_weight ?? 0),
        last_reps: Number(r.last_reps ?? 0),
        estimated_1rm: Number(r.estimated_1rm ?? 0),
      };
    });
    setRecordsMap(map);

    setLoading(false);
  }

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filteredAthletes = useMemo(() => {
    const qq = qAth.trim().toLowerCase();
    if (!qq) return athletes;
    return athletes.filter((a) =>
      `${a.first_name} ${a.last_name}`.toLowerCase().includes(qq)
    );
  }, [athletes, qAth]);

  const filteredExercises = useMemo(() => {
    const qq = qEx.trim().toLowerCase();
    if (!qq) return exercises;
    return exercises.filter((e) => e.name.toLowerCase().includes(qq));
  }, [exercises, qEx]);

  function toggleAthlete(id: string) {
    setSelectedAthletes((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  function toggleExercise(id: string) {
    setSelectedExercises((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  // initialise les charges de séance quand on arrive à l’étape 4
  useEffect(() => {
    if (step !== 4) return;

    setSessionLoads((prev) => {
      const next = { ...prev };

      for (const aId of selectedAthletes) {
        for (const eId of selectedExercises) {
          const k = keyOf(aId, eId);
          if (next[k] != null) continue;

          const rec = recordsMap[k];
          if (!rec) {
            next[k] = 0;
            continue;
          }

          const reps = rec.last_reps || 0;
          const est = rec.estimated_1rm || estimate1RM(rec.last_weight, reps);
          const cycleLoad = est ? roundDown25(est * pct) : 0;
          next[k] = cycleLoad || 0;
        }
      }

      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  function adjustLoad(aId: string, eId: string, delta: number) {
    const k = keyOf(aId, eId);
    setSessionLoads((prev) => {
      const cur = Number(prev[k] ?? 0);
      const next = Math.max(0, cur + delta);
      return { ...prev, [k]: next };
    });
  }

  function setLoadValue(aId: string, eId: string, value: number) {
    const k = keyOf(aId, eId);
    setSessionLoads((prev) => ({ ...prev, [k]: Number.isFinite(value) ? value : 0 }));
  }

  async function saveSession() {
    setSaving(true);
    setErrorMsg(null);
    setSavedMsg(null);

    // on sauvegarde uniquement ce qui est sélectionné
    const upserts: any[] = [];

    for (const aId of selectedAthletes) {
      for (const eId of selectedExercises) {
        const k = keyOf(aId, eId);
        const targetCycleLoad = Number(sessionLoads[k] ?? 0);

        const rec = recordsMap[k];
        const reps = rec?.last_reps && rec.last_reps > 0 ? rec.last_reps : 1;

        // calcul du last_weight cohérent avec le cycle choisi
        // cycleLoad = roundDown25(1RM * pct)
        // 1RM ~ weight * (1 + reps/30)
        // donc weight ~ (cycleLoad / pct) / (1 + reps/30)
        const rawWeight = pct > 0 ? (targetCycleLoad / pct) / (1 + reps / 30) : 0;
        const last_weight = round2(Math.max(0, rawWeight));
        const estimated_1rm = estimate1RM(last_weight, reps);

        upserts.push({
          athlete_id: aId,
          exercise_id: eId,
          last_weight,
          last_reps: reps,
          estimated_1rm,
          updated_at: new Date().toISOString(),
        });
      }
    }

    const { data, error } = await supabase
      .from("athlete_records")
      .upsert(upserts, { onConflict: "athlete_id,exercise_id" })
      .select("athlete_id, exercise_id, last_weight, last_reps, estimated_1rm");

    if (error) {
      setErrorMsg(`Save: ${error.message}`);
      setSaving(false);
      return;
    }

    // refresh local cache recordsMap (pour que la séance reste cohérente)
    const updated = (data as any[] | null) || [];
    setRecordsMap((prev) => {
      const next = { ...prev };
      for (const r of updated) {
        next[keyOf(r.athlete_id, r.exercise_id)] = {
          athlete_id: r.athlete_id,
          exercise_id: r.exercise_id,
          last_weight: Number(r.last_weight ?? 0),
          last_reps: Number(r.last_reps ?? 0),
          estimated_1rm: Number(r.estimated_1rm ?? 0),
        };
      }
      return next;
    });

    setSaving(false);
    setSavedMsg("Séance enregistrée ✅ Les fiches athlètes sont à jour.");
    setTimeout(() => setSavedMsg(null), 2500);
  }

  const chosenAthletes = useMemo(() => {
    const set = new Set(selectedAthletes);
    return athletes.filter((a) => set.has(a.id));
  }, [athletes, selectedAthletes]);

  const chosenExercises = useMemo(() => {
    const set = new Set(selectedExercises);
    // tri par category puis name
    return exercises
      .filter((e) => set.has(e.id))
      .sort((a, b) => {
        const ca = (a.category || "").localeCompare(b.category || "");
        if (ca !== 0) return ca;
        return a.name.localeCompare(b.name);
      });
  }, [exercises, selectedExercises]);

  return (
    <main className="p-6 max-w-6xl mx-auto">
      <div className="flex items-center justify-between gap-4">
        <div>
          <Link href="/dashboard" className="text-sm underline text-gray-600">
            ← Retour dashboard
          </Link>
          <h1 className="text-2xl font-semibold mt-2">Lancer une séance</h1>
          <p className="text-sm text-gray-500 mt-1">
            Étape {step}/4
          </p>
        </div>

        {step === 4 && (
          <button
            onClick={saveSession}
            disabled={saving}
            className="rounded-xl bg-black text-white px-4 py-3"
          >
            {saving ? "Enregistrement..." : "Save"}
          </button>
        )}
      </div>

      {errorMsg && (
        <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {errorMsg}
        </div>
      )}

      {savedMsg && (
        <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          {savedMsg}
        </div>
      )}

      {/* NAV STEPS */}
      <div className="mt-6 flex gap-2">
        <button
          className="rounded-xl border px-4 py-2 text-sm disabled:opacity-40"
          disabled={step === 1}
          onClick={() => setStep((s) => (s > 1 ? ((s - 1) as any) : s))}
        >
          ← Précédent
        </button>

        <button
          className="rounded-xl border px-4 py-2 text-sm disabled:opacity-40"
          disabled={
            (step === 1 && selectedAthletes.length === 0) ||
            (step === 2 && selectedExercises.length === 0) ||
            step === 4
          }
          onClick={() => setStep((s) => (s < 4 ? ((s + 1) as any) : s))}
        >
          Suivant →
        </button>
      </div>

      {/* STEP 1: ATHLETES */}
      {step === 1 && (
        <section className="mt-6 rounded-2xl border overflow-hidden">
          <div className="p-4 border-b">
            <div className="font-semibold">Ajouter des élèves</div>
            <div className="text-sm text-gray-500 mt-1">
              {selectedAthletes.length} sélectionné(s)
            </div>

            <input
              className="mt-3 w-full rounded-xl border p-3"
              placeholder="Rechercher un élève..."
              value={qAth}
              onChange={(e) => setQAth(e.target.value)}
            />
          </div>

          <div className="divide-y">
            {filteredAthletes.map((a) => {
              const checked = selectedAthletes.includes(a.id);
              return (
                <button
                  key={a.id}
                  onClick={() => toggleAthlete(a.id)}
                  className="w-full text-left p-4 hover:bg-gray-50 flex items-center justify-between"
                >
                  <div>
                    <div className="font-medium">
                      {a.first_name} {a.last_name}
                    </div>
                    <div className="text-sm text-gray-500">Cliquer pour {checked ? "retirer" : "ajouter"}</div>
                  </div>
                  <div className={`h-5 w-5 rounded-md border ${checked ? "bg-black border-black" : ""}`} />
                </button>
              );
            })}

            {filteredAthletes.length === 0 && (
              <div className="p-6 text-gray-500">Aucun élève trouvé.</div>
            )}
          </div>
        </section>
      )}

      {/* STEP 2: EXERCISES */}
      {step === 2 && (
        <section className="mt-6 rounded-2xl border overflow-hidden">
          <div className="p-4 border-b">
            <div className="font-semibold">Ajouter des exercices</div>
            <div className="text-sm text-gray-500 mt-1">
              {selectedExercises.length} sélectionné(s)
            </div>

            <input
              className="mt-3 w-full rounded-xl border p-3"
              placeholder="Rechercher un exercice..."
              value={qEx}
              onChange={(e) => setQEx(e.target.value)}
            />
          </div>

          <div className="divide-y">
            {filteredExercises.map((ex) => {
              const checked = selectedExercises.includes(ex.id);
              return (
                <button
                  key={ex.id}
                  onClick={() => toggleExercise(ex.id)}
                  className="w-full text-left p-4 hover:bg-gray-50 flex items-center justify-between"
                >
                  <div>
                    <div className="font-medium">{ex.name}</div>
                    <div className="text-sm text-gray-500">{ex.category || "—"}</div>
                  </div>
                  <div className={`h-5 w-5 rounded-md border ${checked ? "bg-black border-black" : ""}`} />
                </button>
              );
            })}

            {filteredExercises.length === 0 && (
              <div className="p-6 text-gray-500">Aucun exercice trouvé.</div>
            )}
          </div>
        </section>
      )}

      {/* STEP 3: CYCLE */}
      {step === 3 && (
        <section className="mt-6 rounded-2xl border p-5">
          <div className="font-semibold">Choisir le cycle de travail</div>
          <div className="text-sm text-gray-500 mt-1">
            La charge affichée sera calculée pour ce cycle.
          </div>

          <div className="mt-4 flex gap-2 flex-wrap">
            {(["endurance", "volume", "force"] as Cycle[]).map((c) => (
              <button
                key={c}
                onClick={() => setCycle(c)}
                className={`rounded-xl border px-4 py-3 text-sm ${
                  cycle === c ? "bg-black text-white border-black" : "bg-white hover:bg-gray-50"
                }`}
              >
                {CYCLES[c].label} ({Math.round(CYCLES[c].pct * 100)}%)
              </button>
            ))}
          </div>
        </section>
      )}

      {/* STEP 4: SESSION VIEW */}
      {step === 4 && (
        <section className="mt-6 rounded-2xl border overflow-hidden">
          <div className="p-4 border-b">
            <div className="font-semibold">Visuel de séance</div>
            <div className="text-sm text-gray-500 mt-1">
              Cycle : <span className="font-medium">{CYCLES[cycle].label}</span> ({Math.round(pct * 100)}%) •
              Ajuste avec +/- (pas de 2,5)
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="bg-gray-50 text-gray-600">
                <tr>
                  <th className="text-left p-3">Exercice</th>
                  {chosenAthletes.map((a) => (
                    <th key={a.id} className="text-left p-3 whitespace-nowrap">
                      {a.first_name} {a.last_name}
                    </th>
                  ))}
                </tr>
              </thead>

              <tbody className="divide-y">
                {chosenExercises.map((ex) => (
                  <tr key={ex.id}>
                    <td className="p-3 font-medium whitespace-nowrap">{ex.name}</td>

                    {chosenAthletes.map((a) => {
                      const k = keyOf(a.id, ex.id);
                      const val = Number(sessionLoads[k] ?? 0);

                      return (
                        <td key={k} className="p-3">
                          <div className="flex items-center gap-2">
                            <button
                              className="h-9 w-9 rounded-lg border hover:bg-gray-50"
                              onClick={() => adjustLoad(a.id, ex.id, -2.5)}
                            >
                              −
                            </button>

                            <input
                              className="w-24 rounded-lg border p-2 font-semibold"
                              inputMode="decimal"
                              value={val === 0 ? "" : String(val).replace(".", ",")}
                              placeholder="0"
                              onChange={(e) => {
                                const v = Number(String(e.target.value).replace(",", "."));
                                setLoadValue(a.id, ex.id, Number.isFinite(v) ? v : 0);
                              }}
                              onBlur={() => {
                                // snap au 2,5 du dessous quand on sort du champ
                                setLoadValue(a.id, ex.id, roundDown25(Number(sessionLoads[k] ?? 0)));
                              }}
                            />

                            <button
                              className="h-9 w-9 rounded-lg border hover:bg-gray-50"
                              onClick={() => adjustLoad(a.id, ex.id, 2.5)}
                            >
                              +
                            </button>
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                ))}

                {chosenExercises.length === 0 && (
                  <tr>
                    <td className="p-6 text-gray-500" colSpan={1 + chosenAthletes.length}>
                      Aucun exercice sélectionné.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="p-3 text-xs text-gray-500 border-t">
            Le bouton <span className="font-medium">Save</span> enregistre toutes les charges dans les fiches athlètes
            (table <span className="font-medium">athlete_records</span>) via un upsert.
          </div>
        </section>
      )}

      {loading && (
        <div className="mt-6 text-sm text-gray-500">Chargement...</div>
      )}
    </main>
  );
}
