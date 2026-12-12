import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Copy, ExternalLink, Loader2, PlugZap } from "lucide-react";
import { toast } from "sonner";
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

type Connected = {
  environment: "test" | "production";
  last4: string;
  webhookUrl: string;
  testUrl: string;
};

const METHODS = [
  { id: "pix", label: "Pix" },
  { id: "credit_card", label: "Cartão de crédito" },
  { id: "boleto", label: "Boleto" },
] as const;

/** Endereço do aviso, com o passo a passo para colar no painel da Pagar.me. */
export function StoneWebhookSteps({ url }: { url: string }) {
  return (
    <div className="space-y-2 rounded-lg border bg-muted/40 p-3 text-sm">
      <p className="font-medium">Último passo: ativar o aviso de pagamento</p>
      <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
        <li>
          No painel da Pagar.me, abra <strong>Configurações → Webhooks → Criar webhook</strong>.
        </li>
        <li>Cole o endereço abaixo e marque os eventos de pedido (order).</li>
        <li>Salve. Pronto: os pedidos pagos são confirmados sozinhos.</li>
      </ol>
      <div className="flex gap-2">
        <Input
          readOnly
          value={url}
          className="font-mono text-xs"
          onFocus={(e) => e.target.select()}
        />
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label="Copiar endereço"
          onClick={() =>
            void navigator.clipboard.writeText(url).then(() => toast.success("Endereço copiado."))
          }
        >
          <Copy className="size-4" />
        </Button>
      </div>
    </div>
  );
}

/** O lojista conecta a própria Stone/Pagar.me colando a chave secreta. */
export function PagarmeConnect({
  send,
  onDone,
  replacing,
}: {
  send: (body: object) => Promise<unknown>;
  onDone: () => void;
  replacing: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState("");
  const [methods, setMethods] = useState<string[]>(["pix", "credit_card", "boleto"]);
  const [owner, setOwner] = useState(false);
  const connect = useMutation({
    mutationFn: async () =>
      (await send({
        action: "connect-pagarme",
        secretKey: key,
        methods,
        confirmOwner: owner,
      })) as Connected,
    onSuccess: () => {
      setKey("");
      onDone();
    },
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
          <PlugZap className="mr-2 size-4" /> {replacing ? "Trocar chave" : "Conectar"}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Conectar Stone / Pagar.me</DialogTitle>
          <DialogDescription>
            As vendas vão cair direto na sua conta Stone. A chave fica guardada criptografada e não
            aparece de novo.
          </DialogDescription>
        </DialogHeader>
        {done ? (
          <div className="space-y-4 text-sm">
            {done.environment === "production" ? (
              <p className="rounded-lg bg-emerald-50 p-3 text-emerald-900">
                Conta de <strong>produção</strong> conectada (chave …{done.last4}). Sua loja já
                aceita pagamentos pela Stone.
              </p>
            ) : (
              <p className="rounded-lg bg-amber-50 p-3 text-amber-900">
                Chave de <strong>teste</strong> conectada (…{done.last4}). Ela serve só para testar:
                a loja não vende com ela. Para vender, conecte a chave de produção.
              </p>
            )}
            <StoneWebhookSteps url={done.webhookUrl} />
            <Button asChild variant="outline" className="w-full">
              <a href={done.testUrl} target="_blank" rel="noopener noreferrer">
                Abrir pagamento de teste de R$ 1,00 <ExternalLink className="ml-2 size-4" />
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
              <Label htmlFor="stone-secret">Chave secreta</Label>
              <Input
                id="stone-secret"
                type="password"
                placeholder="sk_..."
                value={key}
                onChange={(e) => setKey(e.target.value)}
                autoComplete="off"
                required
              />
              <p className="text-xs text-muted-foreground">
                No painel da Pagar.me: <strong>Configurações → Chaves</strong>. Use a chave secreta
                (começa com sk_). sk_test_ é de teste.
              </p>
            </div>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">Formas de pagamento pela Stone</legend>
              {METHODS.map((m) => (
                <label key={m.id} className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={methods.includes(m.id)}
                    onCheckedChange={(v) =>
                      setMethods((cur) =>
                        v === true ? [...cur, m.id] : cur.filter((x) => x !== m.id),
                      )
                    }
                  />
                  {m.label}
                </label>
              ))}
              <p className="text-xs text-muted-foreground">
                Cada forma é atendida por um só meio de pagamento: as marcadas aqui passam para a
                Stone.
              </p>
            </fieldset>
            <label className="flex items-start gap-2 text-sm">
              <Checkbox checked={owner} onCheckedChange={(v) => setOwner(v === true)} />
              <span>Confirmo que esta conta Stone/Pagar.me é da minha loja.</span>
            </label>
            {connect.isError && (
              <p role="alert" className="text-sm text-destructive">
                {connect.error.message}
              </p>
            )}
            <Button
              type="submit"
              className="w-full"
              disabled={!owner || !key || !methods.length || connect.isPending}
            >
              {connect.isPending && <Loader2 className="mr-2 size-4 animate-spin" />}
              Validar e conectar
            </Button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
