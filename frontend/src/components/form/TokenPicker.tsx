import { Button } from "@/components/ahead/Button";
import { TokenIcon } from "@/components/ahead/TokenIcon";
import { amt } from "@/lib/format";
import type { Network } from "@/lib/networks";
import { TOKEN_INFO, tokensOn, type StreamToken, type Token } from "@/lib/tokens";
import f from "./Form.module.css";

/**
 * Which stablecoin a stream carries: one button per token `network` offers (lib/tokens), each with its mark and the
 * wallet's balance.
 */
export function TokenPicker({
  value,
  onChange,
  balances,
  network,
}: {
  network: Network;
  value: StreamToken;
  onChange: (t: StreamToken) => void;
  balances?: Record<Token, bigint>;
}) {
  return (
    <div className={`${f.segment} ${f.tokenSegment}`} role="group" aria-label="Token">
      {tokensOn(network).map((t) => (
        <Button
          key={t}
          size="small"
          kind={value === t ? "ticket" : "outline"}
          aria-pressed={value === t}
          title={TOKEN_INFO[t].issuer ? `${TOKEN_INFO[t].name} · ${TOKEN_INFO[t].issuer}'s own ${TOKEN_INFO[t].testName}, not from the faucet` : `${TOKEN_INFO[t].name} · test token ${TOKEN_INFO[t].testName}`}
          onClick={() => onChange(t)}
        >
          <span className={f.tokenOption}>
            <TokenIcon token={t} size={18} />
            <span>{t}</span>
            {balances && <span className={f.tokenBal}>{amt(balances[t], "headline")}</span>}
          </span>
        </Button>
      ))}
    </div>
  );
}
