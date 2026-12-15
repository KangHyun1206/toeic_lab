import * as React from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";

interface ConfirmOptions {
  title: string;
  description?: React.ReactNode;
  confirmLabel?: string;
  destructive?: boolean;
}

/** Promise-based confirm: const ok = await confirm({...}) */
export function useConfirm() {
  const [state, setState] = React.useState<(ConfirmOptions & { resolve: (v: boolean) => void }) | null>(null);
  const confirm = React.useCallback(
    (o: ConfirmOptions) => new Promise<boolean>((resolve) => setState({ ...o, resolve })),
    [],
  );
  const close = (v: boolean) => {
    state?.resolve(v);
    setState(null);
  };
  const dialog = (
    <Dialog open={!!state} onOpenChange={(o) => !o && close(false)}>
      {state && (
        <DialogContent title={state.title}>
          {state.description && <div className="text-sm text-muted-foreground">{state.description}</div>}
          <DialogFooter>
            <Button variant="outline" onClick={() => close(false)}>
              취소
            </Button>
            <Button variant={state.destructive ? "destructive" : "default"} onClick={() => close(true)} autoFocus>
              {state.confirmLabel ?? "확인"}
            </Button>
          </DialogFooter>
        </DialogContent>
      )}
    </Dialog>
  );
  return { confirm, dialog };
}
