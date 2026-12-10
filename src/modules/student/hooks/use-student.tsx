"use client";

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { createStudentRuntime } from "../services/runtime";
import {
  StudentError,
  type StudentRuntime,
  type StudentTicket,
} from "../types";
import styles from "../student.module.css";

const RuntimeContext = createContext<StudentRuntime | null>(null);
export function StudentProvider({
  children,
  createRuntime = createStudentRuntime,
}: {
  children: ReactNode;
  createRuntime?: () => Promise<StudentRuntime>;
}) {
  const [runtime, setRuntime] = useState<StudentRuntime | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let disposed = false;
    let stop: (() => void) | undefined;
    void createRuntime()
      .then((value) => {
        if (!disposed) {
          stop = value.start();
          setRuntime(value);
        }
      })
      .catch((cause) => {
        if (!disposed)
          setError(
            cause instanceof Error ? cause.message : "Unable to load the demo.",
          );
      });
    return () => {
      disposed = true;
      stop?.();
    };
  }, [createRuntime]);
  if (!runtime)
    return (
      <div className={styles.boot}>
        <span className={styles.logoMark}>P</span>
        <h1>ParcelFlow AI</h1>
        <p role="status">{error ?? "Getting your campus queue ready…"}</p>
        {error && <p>No mock or live write service has been enabled.</p>}
      </div>
    );
  return (
    <RuntimeContext.Provider value={runtime}>
      {children}
    </RuntimeContext.Provider>
  );
}
export function useStudent() {
  const runtime = useContext(RuntimeContext);
  if (!runtime) throw new Error("StudentProvider is required.");
  const state = useSyncExternalStore(
    runtime.sync.subscribe,
    runtime.sync.getSnapshot,
    runtime.sync.getSnapshot,
  );
  return { ...runtime, ...state };
}
export function useStudentAction() {
  const { sync } = useStudent();
  const locked = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(action: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (cause) {
      if (cause instanceof StudentError && cause.code === "OUTCOME_UNKNOWN")
        sync.markWriteUnknown(cause.message);
      else
        setError(
          cause instanceof Error
            ? cause.message
            : "Something went wrong. Please retry.",
        );
    } finally {
      locked.current = false;
      setBusy(false);
      void sync.refresh();
    }
  }
  function write(
    operation: () => Promise<StudentTicket>,
    onSuccess?: (ticket: StudentTicket) => void,
  ) {
    return run(async () => {
      if (sync.getSnapshot().uncertainWrite)
        throw new StudentError(
          "OUTCOME_UNKNOWN",
          "Recover the previous request outcome before starting another write.",
        );
      const ticket = await operation();
      sync.acceptTicket(ticket);
      onSuccess?.(ticket);
    });
  }
  return { busy, error, run, write, clearError: () => setError(null) };
}
