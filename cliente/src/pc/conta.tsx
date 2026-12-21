// A conta deste PC no servidor da Alice: os pedaços que a instalação (passo 3, canvas "Alice: primeira instalação
// revisada", quadros 3 a 3g) e Ajustes > Sua conta usam. Quem fala com o servidor é o núcleo
// (src/alice_lancador/conta.py); a tela só pede pela lista fechada de comandos do app (window.aliceApp).
import { useCallback, useEffect, useRef, useState } from "react";
import { type ContaInfo, type DadosConta, type ErroConta, ehErroConta, type PonteConta } from "./appPc";

export type Conta = PonteConta;

/** "hoje às 12:31", "ontem às 21:10" ou "em 20/12 às 12:31". */
export function quando(ts: number | null | undefined, agora = new Date()): string {
  if (!ts) return "";
  const d = new Date(ts * 1000);
  const hora = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  const dia = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const dias = Math.round((dia(agora) - dia(d)) / 86_400_000);
  if (dias === 0) return `hoje às ${hora}`;
  if (dias === 1) return `ontem às ${hora}`;
  return `em ${d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} às ${hora}`;
}

const minSeg = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/**
 * O estado da conta, relido de tempos em tempos: a cada 2 s enquanto o navegador do Google está aberto, a cada
 * 15 s esperando a aprovação (a linha muda sozinha para Aprovada) e a cada 30 s com o servidor fora do ar.
 */
export function useConta(app: Partial<Conta> | null) {
  const [dados, setDados] = useState<DadosConta | null>(null);
  const recarregar = useCallback(
    async (atualizar = false) => {
      if (!app?.conta) return;
      const d = await app.conta(atualizar).catch(() => null);
      if (d && !ehErroConta(d)) setDados(d);
    },
    [app],
  );
  useEffect(() => {
    void recarregar(true);
  }, [recarregar]);
  const espera = !dados
    ? null
    : dados.entrada?.metodo === "google"
      ? 2000
      : dados.servidor_fora
        ? 30_000
        : dados.conta?.situacao === "esperando"
          ? 15_000
          : null;
  useEffect(() => {
    if (!espera) return;
    const t = setInterval(() => void recarregar(espera !== 2000), espera);
    return () => clearInterval(t);
  }, [espera, recarregar]);
  return { dados, setDados, recarregar };
}

// --- pedaços ----------------------------------------------------------------------------------------------

const ICONE = {
  relogio: "M12 3.5a8.5 8.5 0 1 0 0 17a8.5 8.5 0 1 0 0-17M12 7.5V12l3 2",
  ok: "M5 12.5l4.5 4.5L19 7.5",
  info: "M12 3.5a8.5 8.5 0 1 0 0 17a8.5 8.5 0 1 0 0-17M12 11v5M12 8v.5",
  alerta: "M12 3.5a8.5 8.5 0 1 0 0 17a8.5 8.5 0 1 0 0-17M12 7.5v5.5M12 16v.5",
  email: "M3 5.5h18v13H3zM3.5 7l8.5 6 8.5-6",
  conversa: "M4 5h16v11H9l-5 4z",
  celular: "M7 3h10v18H7zM11 18h2",
};

export function Ic({ d, tam = 18 }: { d: keyof typeof ICONE; tam?: number }) {
  return (
    <svg
      width={tam}
      height={tam}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={ICONE[d]} />
    </svg>
  );
}

export function Google() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M21.6 12.2c0-.7-.1-1.4-.2-2H12v3.8h5.4a4.6 4.6 0 0 1-2 3v2.5h3.2c1.9-1.7 3-4.3 3-7.3z" fill="#4285F4" />
      <path
        d="M12 22c2.7 0 5-.9 6.6-2.4l-3.2-2.5c-.9.6-2 1-3.4 1-2.6 0-4.8-1.8-5.6-4.1H3.1v2.6A10 10 0 0 0 12 22z"
        fill="#34A853"
      />
      <path d="M6.4 14c-.2-.6-.3-1.3-.3-2s.1-1.4.3-2V7.4H3.1a10 10 0 0 0 0 9.2z" fill="#FBBC05" />
      <path d="M12 5.9c1.5 0 2.8.5 3.8 1.5l2.9-2.9A10 10 0 0 0 3.1 7.4L6.4 10C7.2 7.7 9.4 5.9 12 5.9z" fill="#EA4335" />
    </svg>
  );
}

export function SeloSituacao({ situacao }: { situacao: ContaInfo["situacao"] }) {
  if (situacao === "aprovada")
    return (
      <span className="cta-selo ok">
        <Ic d="ok" tam={13} />
        Aprovada
      </span>
    );
  if (situacao === "recusada") return <span className="cta-selo erro">Não aprovada</span>;
  return (
    <span className="cta-selo espera">
      <Ic d="relogio" tam={13} />
      Esperando aprovação
    </span>
  );
}

export function Avatar({ nome }: { nome: string }) {
  return (
    <span className="cta-avatar" aria-hidden="true">
      {(nome.trim()[0] ?? "?").toUpperCase()}
    </span>
  );
}

export const comoEntrou = (c: ContaInfo) =>
  c.metodo === "google" ? "entrou com o Google" : c.metodo === "email" ? "entrou com e-mail" : "";

/** O cartão da conta (quadros 3d, 3e e 3f): nome, situação, e-mail e quando. */
export function CartaoConta({ c, linha, acao }: { c: ContaInfo; linha: string; acao?: React.ReactNode }) {
  return (
    <div className="cta-cartao">
      <Avatar nome={c.nome} />
      <div className="cta-cartao-corpo">
        <div className="cta-cartao-topo">
          <span className="cta-nome">{c.nome}</span>
          <SeloSituacao situacao={c.situacao} />
        </div>
        <span className="cta-cinza">{[c.email, comoEntrou(c)].filter(Boolean).join(" · ")}</span>
        {linha && <span className="cta-pequeno">{linha}</span>}
      </div>
      {acao && <span className="cta-cartao-acao">{acao}</span>}
    </div>
  );
}

export function Nota({ tom = "info", children }: { tom?: "info" | "erro"; children: React.ReactNode }) {
  return (
    <div role="note" className={`cta-nota ${tom}`}>
      <Ic d={tom === "erro" ? "alerta" : "info"} tam={20} />
      <div>{children}</div>
    </div>
  );
}

export function LinhaErro({ children }: { children: React.ReactNode }) {
  return (
    <span className="cta-erro" role="alert">
      <Ic d="alerta" tam={16} />
      <span>{children}</span>
    </span>
  );
}

/** Os dois botões de entrar. Só aparece o que o servidor tem ligado. */
export function BotoesEntrar({ d, google, email }: { d: DadosConta; google: () => void; email: () => void }) {
  return (
    <div className="cta-botoes">
      {d.entrar.google && (
        <button type="button" className="cta-entrar" onClick={google}>
          <Google />
          Continuar com o Google
        </button>
      )}
      {d.entrar.email && (
        <button type="button" className="cta-entrar" onClick={email}>
          <Ic d="email" />
          Continuar com um e-mail
        </button>
      )}
    </div>
  );
}

export function avisoDoGoogle(d: DadosConta): string | null {
  if (d.aviso === "recusou") return "Você não aceitou no Google. Tente de novo ou use um e-mail.";
  if (d.aviso === "google") return "Não deu para entrar com o Google. Tente de novo ou use um e-mail.";
  return null;
}

// --- o código de 6 números ---------------------------------------------------------------------------------

export function textoDoErro(e: ErroConta | null, temGoogle: boolean, agora = Date.now()): string | null {
  if (!e) return null;
  if (e.erro === "nao_confere")
    return "Esse código não confere. Use o do e-mail mais novo: cada pedido novo troca o código.";
  if (e.erro === "venceu") return "Este código venceu. Mande um código novo: ele chega em alguns segundos.";
  if (e.erro === "travado") {
    const falta = Math.max(0, Math.ceil(((e.travado_ate ?? 0) * 1000 - agora) / 1000));
    return falta >= 299 || !falta
      ? "Foram 5 tentativas erradas. Espere 5 minutos para tentar de novo."
      : `Foram 5 tentativas erradas. Espere ${minSeg(falta)} para tentar de novo.`;
  }
  if (e.erro === "envio")
    return temGoogle
      ? "Não consegui mandar o e-mail agora. Tente de novo ou continue com o Google."
      : "Não consegui mandar o e-mail agora. Tente de novo.";
  if (e.erro === "servidor") return "Não consegui falar com o servidor da Alice. Confira a internet e tente de novo.";
  return e.mensagem || "Não deu. Tente de novo.";
}

export function CaixasCodigo({
  valor,
  mudar,
  erro,
  travado,
  aoCompletar,
}: {
  valor: string;
  mudar: (v: string) => void;
  erro: boolean;
  travado: boolean;
  aoCompletar: (v: string) => void;
}) {
  const caixas = useRef<(HTMLInputElement | null)[]>([]);
  // Colar ou digitar vários números numa caixa deixa o texto rolado para o lado: volta ao começo a cada mudança.
  // biome-ignore lint/correctness/useExhaustiveDependencies: roda a cada valor novo
  useEffect(() => {
    for (const c of caixas.current) if (c) c.scrollLeft = 0;
  }, [valor]);
  const por = (novo: string) => {
    const limpo = novo.replace(/\D/g, "").slice(0, 6);
    mudar(limpo);
    caixas.current[Math.min(limpo.length, 5)]?.focus();
    if (limpo.length === 6) aoCompletar(limpo);
  };
  return (
    <fieldset aria-label="Código de 6 números" className="cta-codigo">
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <input
          key={i}
          ref={(el) => {
            caixas.current[i] = el;
          }}
          type="text"
          inputMode="numeric"
          autoComplete={i === 0 ? "one-time-code" : "off"}
          maxLength={6}
          disabled={travado}
          aria-label={`Número ${i + 1} do código`}
          aria-invalid={erro || undefined}
          className={erro ? "erro" : undefined}
          value={valor[i] ?? ""}
          onChange={(ev) => {
            const v = ev.target.value.replace(/\D/g, "");
            if (v.length > 1) por(valor.slice(0, i) + v);
            else por(valor.slice(0, i) + v + valor.slice(i + 1));
          }}
          onKeyDown={(ev) => {
            if (ev.key === "Backspace" && !valor[i] && i > 0) {
              ev.preventDefault();
              por(valor.slice(0, i - 1));
            }
          }}
        />
      ))}
    </fieldset>
  );
}

/** "Mandar de novo em 0:45", que vira link quando a espera acaba. */
export function useContagem(segundos: number | undefined, chave: unknown): number {
  const [estado, setEstado] = useState({ chave, falta: segundos ?? 0 });
  // Código novo (chave nova): a contagem recomeça já neste desenho, sem mostrar o link por um instante.
  const atual = estado.chave === chave ? estado : { chave, falta: segundos ?? 0 };
  if (atual !== estado) setEstado(atual);
  useEffect(() => {
    const t = setInterval(() => setEstado((e) => ({ ...e, falta: Math.max(0, e.falta - 1) })), 1000);
    return () => clearInterval(t);
  }, []);
  return atual.falta;
}

/**
 * Entrar com um e-mail (quadros 3b e 3c): antes do código, só o campo E-mail e o botão Mandar código; depois, as
 * 6 caixas. Quem desenha o rodapé (Voltar e Entrar) é quem usa, pelo `rodape`.
 */
export function useEntrarEmail(app: Partial<Conta>, d: DadosConta, setDados: (d: DadosConta) => void, nomePc?: string) {
  const [email, setEmail] = useState(d.entrada?.email ?? "");
  const [codigo, setCodigo] = useState("");
  const [erro, setErro] = useState<ErroConta | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [, setTique] = useState(0);
  const enviado = d.entrada?.metodo === "email" ? d.entrada : null;
  const falta = useContagem(enviado?.reenviar_em_s, enviado?.pedido + String(enviado?.reenviar_em_s));
  const travado = erro?.erro === "travado" && (erro.travado_ate ?? 0) * 1000 > Date.now();
  useEffect(() => {
    if (!travado) return;
    const t = setInterval(() => setTique((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, [travado]);

  const responder = (r: DadosConta | ErroConta) => {
    if (ehErroConta(r)) setErro(r);
    else {
      setErro(null);
      setDados(r);
    }
  };
  const mandar = async () => {
    if (!app.contaEmail) return;
    setEnviando(true);
    setCodigo("");
    responder(await app.contaEmail(email.trim(), nomePc));
    setEnviando(false);
  };
  const reenviar = async () => {
    if (!app.contaReenviar) return;
    setCodigo("");
    responder(await app.contaReenviar());
  };
  const conferir = async (c = codigo) => {
    if (!app.contaCodigo || c.length !== 6) return;
    const r = await app.contaCodigo(c);
    responder(r);
  };
  const trocar = async () => {
    setErro(null);
    setCodigo("");
    if (app.contaCancelar) responder(await app.contaCancelar());
  };
  const emailValido = /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email.trim());
  return {
    email,
    setEmail,
    codigo,
    setCodigo,
    erro,
    enviando,
    enviado,
    falta,
    travado,
    mandar,
    reenviar,
    conferir,
    trocar,
    emailValido,
  };
}

export function CorpoEmail({ d, f }: { d: DadosConta; f: ReturnType<typeof useEntrarEmail> }) {
  const textoErro = textoDoErro(f.erro, d.entrar.google);
  if (!f.enviado)
    return (
      <>
        <label className="inst-campo cta-campo">
          <span className="inst-campo-rotulo">E-mail</span>
          <input
            type="email"
            value={f.email}
            maxLength={254}
            autoComplete="email"
            onChange={(ev) => f.setEmail(ev.target.value)}
            onKeyDown={(ev) => {
              if (ev.key === "Enter" && f.emailValido && !f.enviando) void f.mandar();
            }}
          />
        </label>
        <div>
          <button
            type="button"
            className="btn-pc primario"
            disabled={!f.emailValido || f.enviando}
            onClick={() => void f.mandar()}
          >
            Mandar código
          </button>
        </div>
        {textoErro && <LinhaErro>{textoErro}</LinhaErro>}
      </>
    );
  const codigoErrado = f.erro?.erro === "nao_confere" || f.erro?.erro === "travado";
  return (
    <>
      <p className="inst-intro">
        Mandei um código de 6 números para <strong>{f.enviado.email}</strong>. Ele vale por 10 minutos.
      </p>
      <CaixasCodigo
        valor={f.codigo}
        mudar={f.setCodigo}
        erro={codigoErrado}
        travado={f.travado}
        aoCompletar={(c) => void f.conferir(c)}
      />
      {textoErro && <LinhaErro>{textoErro}</LinhaErro>}
      <p className="cta-linha-links">
        {!f.erro && "Não chegou? Confira a pasta de spam. "}
        {f.falta > 0 ? (
          <span className="cta-link desligado">Mandar de novo em {minSeg(f.falta)}</span>
        ) : (
          <button type="button" className="cta-link" onClick={() => void f.reenviar()}>
            {f.erro ? "Mandar um código novo" : "Mandar de novo"}
          </button>
        )}
        {" · "}
        <button type="button" className="cta-link" onClick={() => void f.trocar()}>
          Trocar o e-mail
        </button>
      </p>
    </>
  );
}
