import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { ExternalLink, Loader2, PlugZap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

type Connected = { accountLabel: string; testUrl: string };

/** O lojista conecta a própria InfinitePay só com a InfiniteTag. */
export function InfinitePayConnect({
  send,
  onDone,
  replacing,
}: {
  send: (body: object) => Promise<unknown>;
  onDone: () => void;
  replacing: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [tag, setTag] = useState("");
  const [owner, setOwner] = useState(false);
  const connect = useMutation({
    mutationFn: async () =>
      (await send({ action: "connect-infinitepay", tag, confirmOwner: owner })) as Connected,
    onSuccess: onDone,
  });
  const done = connect.data;

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        if (!v) connect.reset();
      }}
    >
      <DialogTrigger asChild>
        <Button className="mt-4 w-full">
          <PlugZap className="mr-2 size-4" /> {replacing ? "Trocar conta" : "Conectar"}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Conectar InfinitePay</DialogTitle>
          <DialogDescription>
            As vendas da loja vão cair direto na sua conta InfinitePay, por Pix e cartão.
          </DialogDescription>
        </DialogHeader>
        {done ? (
          <div className="space-y-4 text-sm">
            <p className="rounded-lg bg-emerald-50 p-3 text-emerald-900">
              Conta <strong>{done.accountLabel}</strong> conectada. Sua loja já aceita pagamentos.
            </p>
            <p>
              Faça agora o teste: pague <strong>R$ 1,00</strong> pelo link abaixo e confira se o
              valor caiu na sua conta InfinitePay.
            </p>
            <Button asChild className="w-full">
              <a href={done.testUrl} target="_blank" rel="noopener noreferrer">
                Pagar teste de R$ 1,00 <ExternalLink className="ml-2 size-4" />
              </a>
            </Button>
          </div>
        ) : (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              connect.mutate();
            }}
          >
            <div className="space-y-2">
              <Label htmlFor="infinitetag">Sua InfiniteTag</Label>
              <Input
                id="infinitetag"
                placeholder="$sualoja"
                value={tag}
                onChange={(e) => setTag(e.target.value)}
                autoComplete="off"
                required
              />
              <p className="text-xs text-muted-foreground">
                Está no app da InfinitePay, no seu perfil, começando com $.
              </p>
            </div>
            <label className="flex items-start gap-2 text-sm">
              <Checkbox checked={owner} onCheckedChange={(v) => setOwner(v === true)} />
              <span>Confirmo que esta conta InfinitePay é da minha loja.</span>
            </label>
            {connect.isError && (
              <p role="alert" className="text-sm text-destructive">
                {connect.error.message}
              </p>
            )}
            <Button type="submit" className="w-full" disabled={!owner || !tag || connect.isPending}>
              {connect.isPending && <Loader2 className="mr-2 size-4 animate-spin" />}
              Conectar
            </Button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
