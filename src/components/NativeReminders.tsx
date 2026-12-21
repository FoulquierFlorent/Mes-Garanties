import { useEffect, useState } from "react";
import {
  setDevice,
  supportsPush,
  listenForCalendar,
  listenForPushResume,
  isPushTestOrigin,
  sendDeviceTest,
} from "@/lib/native-push";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useNavigate } from "@tanstack/react-router";

export function PushLifecycle() {
  const navigate = useNavigate();
  useEffect(() => {
    if (!supportsPush()) return;
    let live = true;
    const listener = listenForCalendar(() => {
      if (live) void navigate({ to: "/calendrier" });
    }).catch(() => null);
    const refresh = () => {
      void supabase.auth
        .getSession()
        .then(({ data }) => {
          if (live && data.session) return setDevice(data.session.user.id, "refresh");
          return undefined;
        })
        .catch(() => {});
    };
    refresh();
    const resume = listenForPushResume(refresh).catch(() => null);
    return () => {
      live = false;
      void listener.then((h) => h?.remove());
      void resume.then((h) => h?.remove());
    };
  }, [navigate]);
  return null;
}
export function NativeReminders({ user }: { user: string }) {
  const [state, setState] = useState("loading");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [testResult, setTestResult] = useState<"none" | "accepted" | "failed">("none");
  useEffect(() => {
    if (!supportsPush()) return;
    let live = true;
    const load = () => {
      setDevice(user, "status")
        .then((s) => {
          if (live) setState(s);
        })
        .catch(() => {
          if (live) setState("error");
        });
    };
    load();
    const resume = listenForPushResume(load).catch(() => null);
    return () => {
      live = false;
      void resume.then((h) => h?.remove());
    };
  }, [user]);
  if (!supportsPush() || state === "unavailable") return null;
  async function change() {
    setBusy(true);
    setFailed(false);
    setTestResult("none");
    try {
      setState(
        await setDevice(user, state === "on" ? "disable" : state === "error" ? "status" : "enable"),
      );
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  async function test() {
    setBusy(true);
    setTestResult("none");
    try {
      const accepted = await sendDeviceTest(user);
      setTestResult(accepted ? "accepted" : "failed");
      if (!accepted) setState(await setDevice(user, "status"));
    } catch {
      setTestResult("failed");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="my-4 space-y-2 rounded-xl border bg-card p-4">
      <h3 className="font-medium">Notifications sur cet appareil</h3>
      <p className="text-sm text-muted-foreground">
        Un rappel par jour au maximum, selon les alertes de vos objets privés et de vos foyers.
        Aucun nom d’objet ni prix sur l’écran verrouillé. Réactivez les notifications après une
        déconnexion.
      </p>
      <p role="status" className="text-sm">
        {failed || state === "error"
          ? "Réglage non confirmé. Réessayez."
          : state === "denied"
            ? "Autorisez les notifications dans les réglages du téléphone."
            : state === "on"
              ? "Activées pour cette session."
              : state === "loading"
                ? "Vérification…"
                : "Désactivées."}
      </p>
      <Button type="button" disabled={busy || state === "loading"} onClick={change}>
        {busy
          ? "En cours…"
          : state === "on"
            ? "Désactiver"
            : state === "error"
              ? "Réessayer"
              : "Activer les notifications"}
      </Button>
      {state === "on" && isPushTestOrigin() && (
        <div className="space-y-2">
          <Button type="button" variant="outline" disabled={busy} onClick={test}>
            Envoyer une notification de test
          </Button>
          {testResult !== "none" && (
            <p role="status" className="text-sm">
              {testResult === "accepted"
                ? "Envoi accepté par le service de notifications. Vérifiez la réception sur cet appareil."
                : "Test non confirmé. Vérifiez vos réglages puis réessayez après deux minutes."}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
