# Cofre, dados e notas

Dois lugares guardam o que precisa ser exato:

- **Cofre de segredos**: o que a Alice pode usar sem ler. Logins, chaves de programas, dados protegidos (um CPF, a
  carteirinha do plano) e notas seguras.
- **Dados e notas** (em "O que a Alice sabe"): o que ela consulta e repete igual. A placa do carro, uma medida, a
  receita. Em vez de confiar na lembrança, ela lê daqui.

As telas seguem o canvas "Alice: ferramentas, cofre e mexer no PC", aprovado em 30/12/2026.

## Quem vê o quê

| | Você | A Alice (o modelo) |
| --- | --- | --- |
| Senha de um login, chave de um programa | Nunca mais aparece. Dá para trocar. | Sabe que existe. |
| Dado protegido, nota segura | Aparece por 1 minuto, depois da digital ou da senha do aparelho. | Sabe o nome. |
| Dado ou nota aberta | Sempre | Lê, e só muda com o seu sim. |

- O valor fica cifrado em `~/.alice/cofre.db`. A chave mestra fica fora do banco, no cofre do sistema.
- Nenhuma rota e nenhuma ferramenta devolve a senha de um login ou a chave de um programa.
- O processo das ferramentas da Alice abre o banco sem a chave: mesmo um pedido enganado não tem o que ler.
- Mostrar um valor no PC chama a janela do próprio sistema (Windows Hello, Touch ID ou senha no Mac, polkit no
  Linux). Quem pergunta é o núcleo, não a tela. Num computador sem nada disso, a tela avisa antes de mostrar.
- No celular, a digital ou o PIN vem antes, o PC precisa estar ligado e o valor não fica guardado no aparelho. Num
  celular sem bloqueio de tela, nada do cofre aparece.
- O que você copia sai da área de copiar em 1 minuto.

## Usar o que está no cofre

Ela escreve o nome no lugar do valor: `{{cofre:Plano de saúde/Carteirinha}}`. Quem troca pelo valor é o núcleo, na
hora de preencher o site ou de mandar a mensagem, e só depois de conferir que está liberado para quem pede, naquele
campo e naquele site.

O que não está liberado vira um pedido em **Aprovações**: só desta vez, enquanto durar uma frente, por 7 dias ou até
você tirar. Tirar o acesso vale na hora.

- **Login** entra só no site em que foi guardado. Um endereço parecido para tudo, com o aviso de que pode ser golpe.
- **Mensagem**: em Aprovações aparece o nome do dado, e "Mostrar como vai chegar" mostra o texto inteiro só para você.
- **Conector**: recebe a chave no ambiente do programa dele, e só a que você liberou.
- O que venceu para de ser usado até você trocar. O aviso chega 7 dias antes, no PC e no celular.

## O que você escreve na conversa

Uma senha, um token, um cartão ou um CPF que apareça numa mensagem é escondido antes de ir para o modelo, para a
memória, para o log e para o histórico. No lugar fica "escondido por segurança", e a Alice pergunta se você quer
guardar no cofre, apagar de vez ou se não era nada disso. O texto fica cifrado por 1 dia, esperando a sua resposta, e
depois some.

A senha de um site também dá para digitar só na hora de entrar: ela é usada uma vez e não fica guardada em lugar
nenhum.

## Dados e notas

- "A placa do carro é ABC1D23" vira um dado na hora, com Corrigir, Proteger e Não guardar embaixo da resposta.
- Uma medida, uma receita ou um treino vira uma **sugestão** de nota: nada é guardado sem o seu clique. Dá para
  desligar as sugestões no fim da tela.
- O que outra pessoa disse no WhatsApp só entra com o seu sim, e a tela diz de quem veio.
- Um valor novo não apaga o antigo sozinho: ela pergunta "Troco?". As notas guardam as versões.
- **Proteger** leva o valor para o cofre. Ela também oferece esquecer a mensagem em que você contou.

## No código

| Onde | O quê |
| --- | --- |
| `alice/cofre.py`, `alice/cofre_itens.py` | cifra, itens, pastas, validade e quem pode usar |
| `alice/redacao.py` | o que parece segredo num texto |
| `alice/guardados/dados.py` | dados e notas abertos (`~/.alice/dados.db`) |
| `alice/guardados/pedidos.py` | os pedidos, os prazos e a troca do nome pelo valor |
| `alice/guardados/cartoes.py`, `ferramentas.py` | os cartões da conversa e as ferramentas do modelo |
| `alice_sistema/presenca.py` | a janela do sistema que confirma que é você |
| `cliente/src/{pc,celular}/guardados` | as telas |

Um conector pede uma chave no bloco `alice` do `server.json`:

```json
"segredos": [{
  "nome": "Chave do clima",
  "variavel": "CLIMA_API_KEY",
  "ajuda": "Você pega no site do serviço, em Minha conta.",
  "link": "https://exemplo.com/conta"
}]
```

`variavel` é o nome no ambiente do programa. Sem a chave, o conector liga e a primeira ação abre o pedido.
