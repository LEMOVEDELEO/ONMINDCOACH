"use client";

import { useState } from "react";
import { supabase } from "../../../lib/supabase";
import { useRouter } from "next/navigation";

export default function NewAthlete() {
  const router = useRouter();
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [loading, setLoading] = useState(false);

  async function saveAthlete(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);

    await supabase.from("athletes").insert({
      first_name: firstName,
      last_name: lastName,
    });

    setLoading(false);
    router.push("/dashboard");
  }

  return (
    <main className="p-6 max-w-xl mx-auto">
      <h1 className="text-xl font-semibold mb-6">
        Nouvel athlète
      </h1>

      <form onSubmit={saveAthlete} className="space-y-4">
        <input
          className="w-full border rounded-xl p-3"
          placeholder="Prénom"
          value={firstName}
          onChange={(e) => setFirstName(e.target.value)}
        />

        <input
          className="w-full border rounded-xl p-3"
          placeholder="Nom"
          value={lastName}
          onChange={(e) => setLastName(e.target.value)}
        />

        <button
          className="bg-black text-white px-4 py-3 rounded-xl"
          disabled={loading}
        >
          {loading ? "Création..." : "Créer l’athlète"}
        </button>
      </form>
    </main>
  );
}
