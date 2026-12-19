"""Memória em grafo da Alice: Graphiti + Neo4j como derivação do log (etapa 6).

O log SQLite continua sendo a fonte de verdade. O grafo é uma derivação regenerável:
  - `janelas`: junta episódios do log em janelas (uma por bloco de conversa, não uma por mensagem);
  - `derivador`: manda as janelas pendentes ao motor, propaga o esquecer e reconstrói do zero;
  - `custo`: preço por modelo, estimativa antes de rodar e trava de custo e de chamadas;
  - `motor_graphiti`: o motor de verdade (graphiti-core), com o embedding e o rerank do serviço local;
  - `provedores`: o modelo de extração plugável (OpenAI, Gemini, DeepSeek) e um falso determinístico;
  - `roteador` e `consulta`: perguntas de estado atual e de histórico também consultam o grafo;
  - `avaliacao`: compara a etapa 3 (só log) com log + grafo nas perguntas de tempo.

Nada aqui importa graphiti-core no topo: quem não instala o extra `grafo` continua usando a memória.
"""
