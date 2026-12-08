import { Canvas } from "./components/Canvas/Canvas";
import { DialogHost } from "./components/Dialog/DialogHost";
import { ModelEditorHost } from "./components/ModelEditor/ModelEditor";
import { ModelManagerHost } from "./components/ModelManager/ModelManager";
import { SettingsHost } from "./components/Settings/SettingsDialog";
import { Inspector } from "./components/Inspector/Inspector";
import { Palette } from "./components/Palette/Palette";
import { ProblemsPanel } from "./components/ProblemsPanel/ProblemsPanel";
import { ChangesPanel } from "./components/ChangesPanel/ChangesPanel";
import { useShortcuts } from "./components/shortcuts";
import { StatusBar } from "./components/StatusBar/StatusBar";
import { Toolbar } from "./components/Toolbar/Toolbar";
import { YamlEditor } from "./components/YamlEditor/YamlEditor";
import { useDocumentShell } from "./components/useDocumentShell";
import { useMediaColorVars } from "./components/mediaColorVars";
import { useTheme } from "./components/theme";
import { useUi } from "./store";
import "./App.css";

function App() {
  useShortcuts();
  useDocumentShell();
  useMediaColorVars();
  useTheme();
  const problemsOpen = useUi((s) => s.problemsOpen);
  const changesOpen = useUi((s) => s.changesOpen);
  const showYaml = useUi((s) => s.view.showYaml);
  return (
    <div className="app">
      <Toolbar />
      <div className={`app-main${showYaml ? " with-yaml" : ""}`}>
        <Palette />
        <Canvas />
        {/* 上段にインスペクタ、下段に YAML エディタ(SPEC 6章)。エディタは置き場所に依存しない部品 */}
        <aside className="app-side">
          <div className="app-side-inspector">
            <Inspector />
          </div>
          {showYaml && (
            <div className="app-side-yaml">
              <YamlEditor />
            </div>
          )}
        </aside>
      </div>
      {problemsOpen && <ProblemsPanel />}
      {/* 変更の一覧(SPEC 7.8)。問題パネルと同じ場所に出す(どちらか一方だけ開く) */}
      {changesOpen && <ChangesPanel />}
      <StatusBar />
      {/* 管理画面から開く追加・編集のダイアログが、管理画面より手前に出るように先に置く */}
      <ModelManagerHost />
      <SettingsHost />
      <ModelEditorHost />
      <DialogHost />
    </div>
  );
}

export default App;
