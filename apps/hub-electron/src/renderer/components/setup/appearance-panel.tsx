import type { KeyboardEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check } from "lucide-react";
import {
  THEME_IDS,
  THEME_MODE_LABELS,
  THEME_MODES,
  THEMES,
  type AppearanceSettings,
} from "@gaurav-pos/shared";
import { hubApi } from "../../hub-api.js";
import { appearanceQuery } from "../../hooks/use-appearance.js";
import { readCachedAppearance } from "../../lib/appearance.js";
import { messageOf, type NoticeSetter } from "../../lib/format.js";
import "./appearance-panel.css";

type AppearanceData = { appearance: AppearanceSettings };

/** Arrow keys, Home and End move the choice, as in a native radio group. */
function radioKeys<T>(options: readonly T[], current: T, choose: (value: T) => void) {
  return (event: KeyboardEvent<HTMLElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const index = Math.max(0, options.indexOf(current));
    const last = options.length - 1;
    const target =
      event.key === "ArrowRight" || event.key === "ArrowDown" ? (index === last ? 0 : index + 1)
      : event.key === "ArrowLeft" || event.key === "ArrowUp" ? (index === 0 ? last : index - 1)
      : event.key === "Home" ? 0
      : event.key === "End" ? last
      : null;
    if (target === null) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')[target]?.focus();
    if (options[target] !== current) choose(options[target]!);
  };
}

export function AppearancePanel({ setNotice }: { setNotice: NoticeSetter }) {
  const queryClient = useQueryClient();
  const current = useQuery(appearanceQuery);
  const appearance = current.data?.appearance ?? readCachedAppearance();
  const save = useMutation({
    mutationFn: (next: AppearanceSettings) => hubApi.updateAppearance(next),
    // The whole Hub switches on click; a failed save puts the previous look back.
    onMutate: async (next) => {
      await queryClient.cancelQueries({ queryKey: appearanceQuery.queryKey });
      const previous = queryClient.getQueryData<AppearanceData>(appearanceQuery.queryKey) ?? { appearance };
      queryClient.setQueryData<AppearanceData>(appearanceQuery.queryKey, { appearance: next });
      return { previous };
    },
    onError: (error, _next, context) => {
      if (context) queryClient.setQueryData(appearanceQuery.queryKey, context.previous);
      setNotice({ tone: "bad", text: messageOf(error) });
    },
    onSuccess: (result) => queryClient.setQueryData(appearanceQuery.queryKey, result),
  });
  const choose = (change: Partial<AppearanceSettings>) => {
    const next = { ...appearance, ...change };
    if (next.mode !== appearance.mode || next.themeId !== appearance.themeId) save.mutate(next);
  };

  return (
    <section className="panel appearance-panel">
      <div className="panel-title">
        <div>
          <h2>Appearance</h2>
          <span>Applies to Hub and every paired phone. Device follows each screen’s own light or dark setting.</span>
        </div>
      </div>

      <div className="appearance-field">
        <span id="appearance-mode-label">Mode</span>
        <div
          className="ui-segmented appearance-modes"
          role="radiogroup"
          aria-labelledby="appearance-mode-label"
          onKeyDown={radioKeys(THEME_MODES, appearance.mode, (mode) => choose({ mode }))}
        >
          {THEME_MODES.map((mode) => (
            <button
              key={mode}
              type="button"
              role="radio"
              aria-checked={appearance.mode === mode}
              tabIndex={appearance.mode === mode ? 0 : -1}
              className={appearance.mode === mode ? "ui-segmented-item active" : "ui-segmented-item"}
              onClick={() => choose({ mode })}
            >
              {THEME_MODE_LABELS[mode]}
            </button>
          ))}
        </div>
      </div>

      <div className="appearance-field">
        <span id="appearance-theme-label">Theme</span>
        <div
          className="appearance-themes"
          role="radiogroup"
          aria-labelledby="appearance-theme-label"
          onKeyDown={radioKeys(THEME_IDS, appearance.themeId, (themeId) => choose({ themeId }))}
        >
          {THEME_IDS.map((id) => {
            const theme = THEMES[id];
            const selected = appearance.themeId === id;
            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={selected}
                tabIndex={selected ? 0 : -1}
                className="appearance-theme"
                onClick={() => choose({ themeId: id })}
              >
                <span className="appearance-swatch" aria-hidden="true">
                  {([theme.light, theme.dark] as const).map((tokens, index) => (
                    <span key={index} style={{ background: tokens.paper }}>
                      <i style={{ background: tokens.sidebar }} />
                      <b style={{ background: tokens.panel, borderColor: tokens.line }}>
                        <em style={{ background: tokens.primary }} />
                        <em style={{ background: tokens.accent }} />
                      </b>
                    </span>
                  ))}
                </span>
                <span className="appearance-theme-name">
                  {theme.label}
                  {selected ? <Check size={16} aria-hidden="true" /> : null}
                </span>
              </button>
            );
          })}
        </div>
      </div>
      {current.isError && !current.data ? (
        <p className="soft-note" role="status">Couldn’t load the saved appearance: {messageOf(current.error)}</p>
      ) : null}
    </section>
  );
}
