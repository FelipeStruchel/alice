/** O PC inteiro: ligar (com o prazo e a digital ou senha do computador), mudar o prazo e desligar. */
import { useRef, useState } from "react";
import { type ApiAlice, ErroDaApi, type PainelMexer, PRAZOS_INTEIRO, type PrazoInteiro } from "../../nucleo";
import { erroDe, Nota } from "../ferramentas/pecas";
import { Molde } from "./Liberar";
import { LinhaIcone, mexerMudou, Radios } from "./pecas";

const NUNCA = [
  "Não abre o cofre nem as senhas do navegador",
  "Não age como administrador",
  "Não aceita ordem que veio de site, e-mail ou mensagem",
];

export function LigarInteiro({
  api,
  comecaEm = "dia",
  aoLigar,
  aoFechar,
}: {
  api: ApiAlice;
  comecaEm?: PrazoInteiro;
  aoLigar: (p: PainelMexer) => void;
  aoFechar: () => void;
}) {
  const [prazo, setPrazo] = useState<PrazoInteiro>(comecaEm);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  /** este computador não tem digital nem senha para pedir: ele é avisado e decide */
  const [semDigital, setSemDigital] = useState(false);
  const vivo = useRef(true);
  const ligar = async () => {
    setOcupado(true);
    setErro(null);
    try {
      const p = await api.ligarInteiro(prazo, semDigital);
      mexerMudou();
      aoLigar(p);
    } catch (e) {
      if (!vivo.current) return;
      if (e instanceof ErroDaApi && e.codigo === "sem_digital") setSemDigital(true);
      else setErro(erroDe(e));
      setOcupado(false);
    }
  };
  return (
    <Molde
      titulo="Ligar o PC inteiro?"
      larga={580}
      aoFechar={() => {
        vivo.current = false;
        aoFechar();
      }}
      rodape={(fechar) => (
        <>
          <button type="button" className="fe-btn sec" onClick={fechar}>
            Agora não
          </button>
          <button type="button" className="fe-btn" disabled={ocupado} onClick={ligar}>
            {semDigital ? "Ligar assim mesmo" : "Ligar"}
          </button>
        </>
      )}
    >
      <p className="fe-p">
        A Alice vai poder abrir programas, rodar comandos e mexer fora das pastas liberadas. Antes de cada passo que
        muda alguma coisa, ela mostra o que vai fazer e espera o seu sim.
      </p>
      <div>
        <h3 className="mx-ate">Até quando?</h3>
        <Radios nome="mx-prazo" rotulo="Até quando?" opcoes={PRAZOS_INTEIRO} valor={prazo} aoMudar={setPrazo} />
      </div>
      <ul className="mx-itens junto">
        {NUNCA.map((t) => (
          <LinhaIcone key={t} icone="nunca" titulo={t} />
        ))}
      </ul>
      {semDigital ? (
        <Nota>
          <strong>Este computador não tem como confirmar que é você.</strong> Sem senha nem digital, qualquer pessoa que
          sentar aqui pode ligar e aprovar. Se só você usa, pode seguir.
        </Nota>
      ) : (
        <p className="fe-nota">O computador vai pedir a sua senha ou digital para confirmar que é você.</p>
      )}
      {erro && <Nota tom="bad">{erro}</Nota>}
    </Molde>
  );
}
