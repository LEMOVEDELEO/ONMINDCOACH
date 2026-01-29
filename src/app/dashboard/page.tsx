"use client";

import { useEffect, useState } from "react";
import { supabase } from "../../lib/supabase";
import Link from "next/link";
import { useRouter } from "next/navigation";

type Athlete = { id: string; first_name: string; last_name: string };

export default function Dashboard() {
  const router = useRouter();
  const [athletes, setAthletes] = useState<Athlete[]>([]);
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const { data } = await supabase.auth.getSession();
      if (!data.session) router.push("/");
    })();
  }, [router]);

  async function loadAthletes() {
    setLoading(true);
    setErrorMsg(null);
    const { data, error } = await supabase
      .from("athletes")
      .select("id, first_name, last_name")
      .order("last_name");
    setLoading(false);

    if (error) {
      setErrorMsg(error.message);
      return;
    }
    setAthletes(data || []);
  }

  useEffect(() => {
    loadAthletes();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filtered = athletes.filter((a) =>
    `${a.first_name} ${a.last_name}`.toLowerCase().includes(q.toLowerCase())
  );

  async function signOut() {
    await supabase.auth.signOut();
    router.push("/");
  }

  async function deleteAthlete(a: Athlete) {
    const ok = confirm(
      `Supprimer ${a.first_name} ${a.last_name} ?\n\nCela supprimera aussi ses records (charges).`
    );
    if (!ok) return;

    setErrorMsg(null);

    const { error } = await supabase.from("athletes").delete().eq("id", a.id);

    if (error) {
      setErrorMsg(`Suppression : ${error.message}`);
      return;
    }

    setAthletes((prev) => prev.filter((x) => x.id !== a.id));
  }

  return (
    <main className="p-6 max-w-5xl mx-auto">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">Dashboard coach</h1>
        <button onClick={signOut} className="text-sm underline">
          Déconnexion
        </button>
      </div>

      <div className="mt-6 flex gap-3">
        <input
          className="flex-1 rounded-xl border p-3"
          placeholder="Rechercher un athlète (nom/prénom)"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />

        <div className="flex gap-2">
          <Link href="/dashboard/session" className="rounded-xl border px-4 py-3">
            Lancer une séance
          </Link>

          <Link href="/dashboard/new" className="rounded-xl bg-black text-white px-4 py-3">
            + Ajouter
          </Link>
        </div>
      </div>

      {errorMsg && (
        <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {errorMsg}
        </div>
      )}

      <div className="mt-6 rounded-2xl border overflow-hidden">
        <div className="p-3 text-sm text-gray-500 border-b">
          {loading ? "Chargement..." : `${filtered.length} athlète(s)`}
        </div>

        <div className="divide-y">
          {filtered.map((a) => (
            <div key={a.id} className="p-4 hover:bg-gray-50 flex items-center justify-between gap-3">
              <Link href={`/athlete/${a.id}`} className="flex-1 min-w-0">
                <div className="font-medium truncate">
                  {a.first_name} {a.last_name}
                </div>
                <div className="text-sm text-gray-500">Ouvrir la fiche</div>
              </Link>

              <button
                onClick={() => deleteAthlete(a)}
                className="rounded-xl border px-3 py-2 text-sm hover:bg-white"
                title="Supprimer"
              >
                🗑
              </button>
            </div>
          ))}

          {!loading && filtered.length === 0 && (
            <div className="p-6 text-gray-500">Aucun athlète.</div>
          )}
        </div>
      </div>
    </main>
  );
}
