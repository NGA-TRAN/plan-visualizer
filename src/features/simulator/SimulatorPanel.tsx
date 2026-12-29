import { useState } from "react";
import { LESSONS, OperatorLesson, revision } from "virtual:simulator-lessons";
import { useAppStore } from "@/store";

const operators = LESSONS.filter(
  ({ category }) => category === "basic-operators",
);

export default function SimulatorPanel({ active }: { active: boolean }) {
  const theme = useAppStore((state) => state.theme.resolved);
  const [lesson, setLesson] = useState("datasource-exec");
  return (
    <section className="@container min-w-0 space-y-3 text-sm text-gray-900 dark:text-gray-100">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <label className="flex min-w-0 flex-1 flex-col gap-1 font-medium @lg:flex-row @lg:items-center @lg:gap-3">
          <span className="shrink-0">Basic operators</span>
          <select
            className="input min-w-0 max-w-full py-1.5 font-normal @lg:w-auto"
            value={lesson}
            onChange={(event) => setLesson(event.target.value)}
          >
            {operators.map(({ id, label }) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <span className="w-full text-xs text-gray-600 @2xl:w-auto dark:text-gray-400">
          {import.meta.env.DEV ? "Local build" : "Build"} {revision} · Runs in
          your browser
          {import.meta.env.PROD && __SIMULATOR_NOTICES__ && (
            <>
              {" · "}
              <a
                className="underline"
                href={`${__SIMULATOR_NOTICES__}LICENSE.txt`}
                target="_blank"
                rel="noopener noreferrer"
              >
                Simulator license
              </a>
              {" · "}
              <a
                className="underline"
                href={`${__SIMULATOR_NOTICES__}NOTICE.txt`}
                target="_blank"
                rel="noopener noreferrer"
              >
                Simulator notices
              </a>
            </>
          )}
        </span>
      </div>
      <OperatorLesson key={lesson} id={lesson} active={active} theme={theme} />
    </section>
  );
}
