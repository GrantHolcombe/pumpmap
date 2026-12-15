// Starting a routine: begins a run of it and opens Home's view of today, where its progress and
// Next button are, ready to log each exercise.
import { ref } from "vue";
import { useRouter } from "vue-router";
import { api, type Routine } from "./api";
import { askPro, hasPro, needsPro } from "./pro";
import { session } from "./session";
import { workoutDay } from "./workout";

export function useStartRoutine() {
  const router = useRouter();
  /** The routine being started, if any. */
  const starting = ref<number | null>(null);
  const startError = ref("");

  async function start(routine: Pick<Routine, "id" | "received">) {
    // Routines are Pro, but one from a shared link is free to use.
    if (!routine.received && !hasPro(session.user)) return askPro("Routines");
    starting.value = routine.id;
    startError.value = "";
    try {
      const run = await api.startRoutine(routine.id);
      router.push(`/?day=${workoutDay(run)}`);
    } catch (e) {
      if (needsPro(e)) askPro("Routines");
      else startError.value = (e as Error).message;
    } finally {
      starting.value = null;
    }
  }
  return { start, starting, startError };
}
