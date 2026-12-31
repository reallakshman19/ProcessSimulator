import { getAudienceShell } from "./shells";
import { useStudioStore } from "./state/store";

export function App() {
  const activeShell = useStudioStore((s) => s.activeShell);
  const shell = getAudienceShell(activeShell);
  if (!shell) return null;
  const ShellComponent = shell.component;
  return <ShellComponent />;
}

export default App;
