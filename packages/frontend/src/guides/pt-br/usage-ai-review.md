# Revisão por IA

## Visão geral

Além das verificações automáticas de LQA, o app pode usar um modelo de IA para
revisar seu conteúdo. Há duas abas de revisão por IA, além de uma fila de
revisão manual. Toda revisão por IA exige o cofre de credenciais desbloqueado
e um provedor de IA que possa revisar (o DeepL não pode). No **modo Simples**,
ele é ativado quando você configura o provedor; no **modo Avançado**,
na **Configuração global**.

## Revisão da tradução por IA

A aba **Revisão da tradução por IA** tem um avaliador de IA que pontua as
traduções concluídas quanto a **precisão, fluência, terminologia e tom**.

- Clique em **Revisar a última execução** para avaliar a execução de tradução
  concluída mais recente (ou comece uma revisão a partir de uma execução
  específica na aba **Atividade**).
- Percorra os resultados sinalizados; cada veredicto mostra a origem, a
  tradução, uma **pontuação** e, muitas vezes, uma **sugestão**.
- **Aplique** uma sugestão para substituir a tradução, ou **Aplicar todas as
  sugestões** para aplicá-las de uma vez. Um aviso aparece se uma sugestão
  fosse eliminar tags, placeholders ou quebras de linha.

## Verificar avisos com IA

Uma tradução correta também pode receber um aviso, por exemplo quando escreve um número por extenso. Com **Verificar com IA**, abaixo dos avisos de uma tradução, uma IA diz se eles estão corretos.

- **Apenas este texto** verifica um texto. **Toda a tradução** revisa todas as traduções e também verifica todos os avisos delas.
- Escolha o módulo e, se usar seu próprio provedor de IA, também o modelo. Depois clique em **Verificar**. Nada é enviado antes disso. A verificação usa seu próprio provedor de IA ou o NARN Freeway e conta nos limites dele, como qualquer revisão por IA.
- A resposta fica na aba **Revisão da tradução por IA**: **Falso alarme** ou **Aviso correto**, com o motivo. Se a IA encontrar um erro, ela sugere uma correção. Mesmo sem erro, ela pode oferecer uma versão que não tem aviso.
- A IA só dá a opinião dela. Ela nunca ignora um aviso nem altera um texto sozinha: quem faz isso é você, com **Ignorar** ou **Aplicar sugestão**.
- Uma resposta só vale para o texto que a IA viu. Se você mudar o texto, ainda pode ler a resposta antiga.

Só o dono do projeto vê o botão, e não no celular. Ele não aparece para erros que bloqueiam uma tradução nem para o Pseudo Test. Se o texto tiver alterações não salvas, salve-o primeiro.

## Revisão da origem por IA

A aba **Revisão da origem por IA** verifica **o próprio texto de origem** —
é apenas informativa e nunca altera traduções.

1. Escolha as verificações a executar: **erro de digitação**, **gramática**,
   **terminologia**, **clareza** e conteúdo **impróprio**.
2. Escolha o **módulo** e o **modelo** e, opcionalmente, o **idioma da
   resposta** para as constatações.
3. Clique em **Iniciar revisão**. Ela roda em segundo plano — acompanhe o
   progresso na aba **Atividade**.
4. Revise cada constatação e **Aprove** ou **Ignore** — uma reescrita da
   origem sugerida pode ser copiada.

## Revisão manual

A aba **Revisão manual** é uma fila de revisão humana. Traduções marcadas
como **Precisa de revisão** (ou **Sinalizada**) aparecem aqui, onde você pode
**Aprovar**, **Editar**, **Sinalizar**, **Retraduzir** ou pedir uma
**retrotradução** para a origem como referência. Atalhos de teclado agilizam
o trabalho: `↑`/`↓` para mover, `a` para aprovar, `e` para editar. Três visões alternam a fila: **Precisa de revisão**, **De órfãos** (as traduções vindas da aba **Órfãos**; elas também aparecem em **Precisa de revisão**) e **Sinalizadas**.
