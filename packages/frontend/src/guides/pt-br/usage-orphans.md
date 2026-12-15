# Aba Órfãos

## Visão geral

Na aba **Órfãos** você revisa as entradas que ficaram de fora da sua última importação. Elas costumam aparecer depois de uma reimportação em que uma linha foi removida ou teve o texto de origem alterado: o texto alterado chega como uma entrada nova, e a antiga espera aqui com as traduções dela, para você não perder trabalho.

Cada órfão é pareado com a entrada em que ele provavelmente se transformou, e a fila à esquerda agrupa os órfãos pelo que mudou:

* **Apenas números**: só números mudaram, e a linha mostra a mudança, por exemplo **25 → 30**. Textos que diferem apenas em pontuação, espaços ou maiúsculas também aparecem aqui.
* **Texto alterado**: a redação mudou. O órfão é pareado com a entrada mais parecida, e a linha mostra o quanto ela se parece.
* **Sem correspondência**: nenhuma entrada é parecida o bastante.
* **Pareamento pendente**: só aparece quando alguns órfãos não puderam ser pareados, porque eram muitos para uma só passada ou a similaridade de texto não está disponível neste banco de dados. Escolha a entrada deles manualmente ou volte depois de resolver os outros.

O texto de script de cliente é pareado primeiro pelo Text Mapping ID, e essas linhas levam o selo **mesma chave**.

A importação em si não muda nada aqui: cada pareamento e cada tradução proposta esperam até você aceitá-los.

## O que você pode fazer

Selecione um órfão para ver o pareamento dele: a alteração do texto de origem, a entrada de destino (use **trocar** para escolher outra) e uma linha por idioma. Cada linha mostra o texto que o idioma terá depois de aceitar, marcado em relação à tradução do órfão do mesmo jeito que a alteração do texto de origem. A cor do selo do idioma diz o que vai acontecer com a tradução; passe o ponteiro sobre o selo para ler, com o motivo quando houver:

* **ajustada** (verde): o número novo é escrito na tradução existente, no mesmo formato que essa tradução já usa.
* **precisa de IA** (azul): a tradução precisa da IA, porque a redação mudou ou uma simples troca de número poderia dar errado, por exemplo porque o número está escrito por extenso ou o número novo pede outra forma de plural. **Gerar com IA** escreve um rascunho; sem rascunho, ao aceitar a tradução antiga é transferida e sinalizada como precisa de revisão. Enquanto o rascunho é gerado, a linha mostra um indicador de carregamento, e se ele falhar o ícone de informação diz por quê.
* **rascunho de IA** (azul): a IA rascunhou a tradução atualizada, marcada em relação à antiga como as outras linhas. Passe o ponteiro sobre o selo para ver qual módulo e qual modelo a escreveram. Ao aceitar, ela é salva como tradução de IA e, a menos que **Enviar os rascunhos de IA aceitos para revisão manual** esteja desativada, vai para **Revisão manual**; um rascunho que reescreveu muito mais do que a edição da origem exigia traz um aviso e vai para lá mesmo com essa configuração desativada. Se você o mudar com o lápis, ele é salvo como sua tradução manual. Uma linha que você marcou mostra o rascunho seja qual for a cor dela; o botão de seta ao lado do lápis deixa o rascunho de lado e volta à proposta da própria linha.
* **transferida** (cinza): a tradução passa sem alterações.
* **mantida da importação** (contornado): a entrada de destino já tem uma tradução própria, diferente, e ela fica. Passe o ponteiro sobre o texto para ver que ele veio da importação. O botão de relógio ao lado do lápis muda a linha para a tradução do órfão, atualizada com os números novos como as outras linhas, ou deixada para um rascunho de IA quando isso puder dar errado.
* **precisa de revisão** (âmbar): a IA não pode rodar para este idioma (nenhum módulo com IA está ativado, ou a entrada não está marcada para tradução), então a tradução do órfão é transferida e marcada para revisão. Quando só a forma plural está em dúvida, o número novo já vem escrito, e você só corrige as palavras ao redor. O ícone de informação ao lado do selo diz por que uma linha precisa de revisão.
* **já atualizada na importação** (contornado): a entrada de destino já tem a tradução atualizada.
* **editada**: você mesmo alterou o texto.

Use o lápis de qualquer linha para alterar o texto antes de aceitar, até uma tradução mantida da importação; `Escape` cancela a edição, e sua edição conta como tradução manual. O texto ajustado ou transferido mantém a etiqueta de quem o escreveu: uma tradução manual continua manual, uma de IA continua de IA, e uma revisada continua revisada. O seletor ao lado de **Traduções** mostra cada alteração na própria linha ou coloca a tradução antiga em uma linha separada acima da nova; este navegador lembra a sua escolha. Quando nenhum módulo com IA está ativado, um aviso acima das traduções informa isso e leva à **Configuração global**.

* **Aceitar** (`Enter`) aplica as propostas e remove o órfão. As categorias, o tom e outros dados do órfão são copiados para a entrada de destino onde ela não tiver os seus, e o texto antigo fica no histórico dessa entrada, de onde você pode restaurá-lo.
* **Gerar com IA** (`R`) transforma as linhas em uma lista de seleção, com as linhas que precisam de IA já marcadas. Marque qualquer outra linha que tenha uma tradução antiga para que a IA a refaça também, mesmo ajustada ou editada, e pressione **Gerar** (`R`) para rascunhar as linhas marcadas, ou **Cancelar** (`Escape`). **Aceitar** espera até lá. Nada é salvo até você aceitar, e um rascunho é descartado quando o órfão ou os textos de onde ele saiu mudam.
* **Pular** (`S`) deixa o órfão para depois. `J` e `K`, ou as setas, movem você pela fila.
* **Excluir órfão** (`Delete`) remove de vez o órfão e as traduções dele, depois de uma confirmação.
* **Aceitar todas as mudanças de números** aceita de uma vez todo o grupo “Apenas números”. A dica do botão diz quantas traduções serão ajustadas, quantos rascunhos de IA serão salvos e quantos idiomas serão transferidos para revisão.
* **Gerar rascunhos de IA** rascunha as linhas que precisam de IA e ainda não têm rascunho, em todos os órfãos ou só nos marcados.
* **Excluir todos sem correspondência** exclui o grupo “Sem correspondência” depois de uma confirmação. Órfãos com pareamento pendente nunca entram.
* Marque órfãos para usar **Excluir selecionadas**, ou **Atualizar** a fila. Os botões do cabeçalho mostram só ícones: passe o ponteiro sobre um para ver o nome.
* **Opções de IA** define o módulo, o modelo e o esforço de raciocínio dos rascunhos e das revisões de IA iniciados aqui. O botão mostra o módulo e o modelo em uso, e a sua escolha fica salva para o projeto. Enquanto você não escolher, é usado o módulo de IA mais barato; o NARN Freeway é oferecido quando há um modelo gratuito pronto e, nesse caso, escolhe um para cada execução. O botão de engrenagem tem três configurações: **Revisão por IA das traduções ajustadas** faz a IA revisar as traduções ajustadas toda vez que você aceitar, **O texto do órfão prevalece por padrão** faz cada linha mantida da importação começar com a tradução do órfão, e **Enviar os rascunhos de IA aceitos para revisão manual** manda para **Revisão manual** os rascunhos de IA que você aceita. Ela vem ativada por padrão e fica salva por projeto neste navegador.

A IA mantém a redação e o tom da tradução existente e muda só o que o novo texto de origem exige. Os rascunhos rodam em segundo plano, aparecem na aba **Atividade** e surgem nas linhas quando ficam prontos. Eles são salvos com o órfão, então continuam lá depois de recarregar, e nada chega à entrada até você aceitar. **Parar rascunhos** encerra os rascunhos do órfão em que você está e dos órfãos gerados junto com ele (o botão mostra então quantos são), e volta as linhas ao que eram; quando os rascunhos falham, uma mensagem diz o motivo.

## Fluxo de trabalho

1. Reimporte seu CSV de origem pela aba **Dados**. O resultado da importação diz quantas entradas viraram órfãs, com um breve detalhamento, e **Revisar órfãos** abre esta aba. Enquanto houver órfãos esperando, a aba Órfãos mostra quantos são na barra lateral.
2. Comece por **Apenas números**: confira um ou dois pareamentos e depois use **Aceitar todas as mudanças de números**.
3. Passe por **Texto alterado**: confira se cada órfão está pareado com a entrada certa, use **trocar** se não estiver e depois **Gerar com IA**, confira os rascunhos e **Aceitar**.
4. Em **Sem correspondência**, escolha uma entrada com **trocar** quando o texto ainda existir de outra forma, e remova o resto com **Excluir todos sem correspondência**.
5. Confira os rascunhos de IA aceitos e as traduções transferidas com a marcação precisa de revisão em **Revisão manual**, em **De órfãos**.

Quando a fila está vazia, toda entrada importada corresponde ao projeto atual — nada está órfão.
