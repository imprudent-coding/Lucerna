import type { Point } from "@lucerna/engine";
import type { Scene } from "@lucerna/schema";
import { hasProvisionalGrid, type SceneEdit } from "@lucerna/table";
import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../components/buttons.tsx";
import { useGm } from "../gm-context.ts";
import { ShortcutList } from "../ShortcutList.tsx";
import { useActiveShortcuts, useShortcuts } from "../shortcuts.ts";
import { ToolPanel } from "../ToolPanel.tsx";
import { describeSeen } from "./describe.ts";
import { EditorContext, type EditorState, type ToolHistory } from "./editor-context.ts";
import "./editor.css";
import { Legend } from "./Legend.tsx";
import { EDITOR_TOOLS } from "./tools.ts";

const LEAVE_KEY = "V";

/** The mode that changes what is drawn on the scene. Tokens do not move meanwhile. */
export function Editor() {
  const { scene } = useGm();
  return scene && <EditorOf scene={scene} />;
}

function EditorOf({ scene }: { scene: Scene }) {
  const { t } = useTranslation();
  const { editing, setMode, view } = useGm();
  const [toolId, setToolId] = useState(scene.walls.length > 0 ? "select" : "pen");
  const [isSnapping, setIsSnapping] = useState(true);
  const { problems } = editing;
  const [said, setSaid] = useState({ text: "", problems });
  const say = useCallback((text: string) => setSaid({ text, problems }), [problems]);
  const [toolHistory, setToolHistory] = useState<ToolHistory | null>(null);
  const [cursor, setCursor] = useState<Point | null>(null);
  const focusMap = useCallback(
    () => view?.canvas.closest(".scene-map")?.querySelector<HTMLElement>(".gm-map-focus")?.focus(),
    [view],
  );
  const editor = useMemo<EditorState>(
    () => ({ isSnapping, say, setToolHistory, cursor, setCursor, focusMap }),
    [isSnapping, say, cursor, focusMap],
  );

  const chooseTool = (id: string) => {
    setToolId(id);
    say("");
    // The next Enter is for the map, not for the button of the tool.
    focusMap();
  };
  const sayDone = (key: "gm.editor.undone" | "gm.editor.redone", edit: SceneEdit | null) => {
    const seen = edit && describeSeen(t, edit, scene);
    if (edit) say(seen ? `${t(key)} ${t("gm.editor.now", { what: seen })}` : t(key));
  };
  const undo = () => {
    if (toolHistory) toolHistory.undo?.();
    else sayDone("gm.editor.undone", editing.undo());
  };
  const redo = () => {
    if (toolHistory) toolHistory.redo?.();
    else sayDone("gm.editor.redone", editing.redo());
  };
  const toggleSnapping = () => {
    setIsSnapping(!isSnapping);
    say(t(isSnapping ? "gm.editor.snapOff" : "gm.editor.snapOn"));
  };
  const canUndo = toolHistory ? toolHistory.undo !== null : editing.canUndo;
  const canRedo = toolHistory ? toolHistory.redo !== null : editing.canRedo;
  useShortcuts([
    ...EDITOR_TOOLS.map((tool) => ({
      keys: [tool.key],
      name: tool.name(t),
      run: () => chooseTool(tool.id),
    })),
    { keys: ["Ctrl+Z"], name: t("gm.editor.undo"), run: undo },
    { keys: ["Ctrl+Shift+Z", "Ctrl+Y"], name: t("gm.editor.redo"), run: redo },
    { keys: ["N"], name: t("gm.editor.snap"), run: toggleSnapping },
  ]);
  const shortcuts = useActiveShortcuts("tool");
  const tool = EDITOR_TOOLS.find(({ id }) => id === toolId);

  return (
    <EditorContext value={editor}>
      <div className="editor-status">
        <strong>{t("gm.editor.mode", { tool: tool?.name(t) })}</strong>
        <span role="status">{said.problems === problems && said.text}</span>
      </div>
      <ToolPanel title={t("gm.editor.title")} takesFocus={false}>
        <div className="editor">
          <div role="group" className="editor-tools" aria-label={t("gm.editor.tools")}>
            {EDITOR_TOOLS.map(({ id, name, icon, key }) => (
              <Button
                key={id}
                aria-pressed={id === toolId}
                aria-keyshortcuts={key}
                onClick={() => chooseTool(id)}
              >
                {icon}
                {name(t)}
              </Button>
            ))}
          </div>
          <div className="editor-actions">
            <Button aria-keyshortcuts="Control+Z" isBlocked={!canUndo} onClick={undo}>
              {t("gm.editor.undo")}
            </Button>
            <Button aria-keyshortcuts="Control+Shift+Z" isBlocked={!canRedo} onClick={redo}>
              {t("gm.editor.redo")}
            </Button>
          </div>
          {hasProvisionalGrid(scene) && <p className="editor-note">{t("gm.scale.notSaved")}</p>}
          {tool && <tool.Active key={tool.id} scene={scene} />}
          <Button aria-pressed={isSnapping} aria-keyshortcuts="N" onClick={toggleSnapping}>
            {t("gm.editor.snap")}
          </Button>
          <p className="gm-panel-help">{t("gm.editor.snapHelp")}</p>
          <details>
            <summary>{t("gm.editor.legend")}</summary>
            <Legend />
          </details>
          <details>
            <summary>{t("gm.keys.title")}</summary>
            <ShortcutList shortcuts={shortcuts} />
          </details>
          <Button kind="primary" aria-keyshortcuts={LEAVE_KEY} onClick={() => setMode("select")}>
            {t("gm.editor.leave")}
          </Button>
        </div>
      </ToolPanel>
    </EditorContext>
  );
}
