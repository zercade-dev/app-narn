# NARN Freeway

## Visão geral

**NARN Freeway** é um conjunto compartilhado de modelos de IA de plano gratuito para o qual o aplicativo encaminha trabalho automaticamente — sem precisar de cartão de crédito. As chaves de provedor continuam sendo suas; o que o Freeway acrescenta é a contabilidade. Ele acompanha quanta cota gratuita resta em cada provedor, escolhe um modelo para cada lote e passa para outro quando um modelo está com limite de taxa ou esgotado no dia.

Aponte o roteamento para o Freeway e você nunca mais escolhe modelo: o trabalho do Freeway não tem ajuste de modelo nem de esforço de raciocínio, porque a escolha é feita a cada lote, para cada idioma, entre o que o conjunto conseguir atender naquele momento.

## Como ligar

Um projeto recém-criado, ainda sem regras de roteamento, oferece o botão **Deixar o NARN Freeway cuidar de tudo** na aba [Roteamento](guide:usage-routing) — um clique cria uma regra abrangente apontando para o conjunto gratuito. Mesmo sem esse clique, um projeto sem nenhuma regra é traduzido pelo Freeway até você escolher um provedor.

Fora isso, escolha **NARN Freeway** como qualquer outro provedor: no seletor simples da aba Roteamento, para mandar o projeto inteiro, ou como módulo de uma regra específica em **Avançado**, para usá-lo em alguns idiomas e um provedor pago em outros.

Duas coisas precisam estar prontas antes: ao menos um provedor gratuito precisa ter no [cofre de credenciais](guide:usage-vault) uma chave que o Freeway possa usar, e o cofre precisa estar desbloqueado — enquanto ele estiver trancado, todo provedor do Freeway aparece como se não tivesse chave.

## Quais provedores ele usa

O Freeway se apoia nos planos gratuitos dos provedores que você já configurou como módulos. Hoje ele sabe usar:

* **Gemini** — a maior franquia gratuita, e a origem da maioria dos modelos mais fortes do conjunto.
* **Groq** — rápido, com uma contagem diária de requisições generosa.
* **OpenRouter** — os modelos gratuitos que ele hospeda.
* **DeepL** — a franquia mensal de caracteres do plano gratuito, para tradução automática clássica.

<!-- local-only -->

* **GitHub Copilot** — se você tiver uma assinatura do Copilot.

<!-- /local-only -->

Um provedor sem chave é simplesmente ignorado. Cada chave a mais amplia o conjunto e reduz a chance de uma execução ter que esperar.

## Como evitar cobranças

O Freeway usa os planos gratuitos dos provedores, mas é a sua chave que define se você paga. Uma chave do Gemini de um projeto do Google Cloud com faturamento ativado gera cobranças, assim como uma chave do Groq de uma conta com plano pago. No DeepL, só são gratuitas as chaves que terminam em “:fx”.

O mais seguro é uma chave gratuita que só o Freeway usa. Você pode adicionar uma para o Gemini e uma para o Groq:

1. Abra o [cofre de credenciais](guide:usage-vault) e escolha **Simples**.
2. Em **Chave para o NARN Freeway**, clique em **Adicionar chave gratuita**.
3. Cole a chave e clique em **Adicionar**. Depois digite a sua **senha do cofre** e clique em **Salvar**.

O Freeway então usa só essa chave para o provedor. Confira se ela é mesmo gratuita: o NARN sempre a marca como **Plano gratuito** e não tem como verificar isso.

* Se você escolheu uma instância para o provedor no painel **NARN Freeway**, o Freeway continua usando essa. Escolha **Automático** lá antes de adicionar a chave. Até a nova chave ser salva, o Freeway pode usar a sua chave **Default**. Se essa chave for paga, marque-a antes como **Paga**; caso contrário, você paga por ela.
* Se o NARN disser que o Freeway ainda não usa a chave, clique em **Tentar novamente**. Se a mensagem sumiu, escolha a instância **NARN Freeway** para o provedor no painel **NARN Freeway**. Se ela não estiver lá, adicione a chave de novo. Até isso dar certo, o Freeway pode usar outra chave sua, e se ela for paga mas não tiver marcação, você paga.
* Marque também as suas outras chaves como **Plano gratuito** ou **Paga**. O Freeway não mexe nas chaves pagas, mas pode usar uma chave sem marcação. O OpenRouter é a exceção, porque o Freeway só usa os modelos gratuitos dele, que não custam nada, seja qual for a chave.

Em **Avançado**, você também pode escolher uma instância para o Freeway. Na **Configuração global**, clique em **Adicionar instância** no provedor, escolha a chave gratuita no campo **Chave** e selecione essa instância no menu suspenso do provedor, no painel **NARN Freeway**. O Freeway então usa só essa instância. Se a chave dela estiver ausente ou for recusada, o Freeway deixa o provedor de fora, e o painel diz por quê.

Se você remover a chave do NARN Freeway, o provedor volta para **Automático** em todos os seus dispositivos. O Freeway pode então usar outra chave sua que não esteja marcada como **Paga**, normalmente **Default**. Se essa chave não tiver marcação mas for paga, você paga por ela, então marque suas chaves antes. Se o Freeway não deve usar o provedor de jeito nenhum, escolha **Desativado** no painel.

## Acompanhando o conjunto

O painel **NARN Freeway** na tela de configuração mostra o conjunto inteiro de relance: a chave de cada provedor e, por modelo, seu **Estado**, a cota **Restante**, o **Próximo reset** e três notas de 0 a 100 — qualidade da **Tradução**, **Velocidade** e **Geral** —, seguidas da **Taxa de aprovação** recente por idioma. Um modelo lento demais para trabalho em lote mostra **Muito lento** no lugar da nota de velocidade, e **Não medido** significa que o NARN ainda não tem dados dele.

Duas configurações ficam acima da lista de provedores. **Priorizar** escolhe como o conjunto equilibra qualidade e velocidade: **Qualidade** favorece a qualidade da tradução e usa a velocidade só para desempatar, **Equilibrado** (o padrão) evita modelos lentos quando há um bom e mais rápido disponível, e **Velocidade** favorece modelos mais rápidos sem deixar de proteger a qualidade da tradução. **Sempre continuar com modelos de qualidade inferior** controla o que acontece quando só restam modelos mais fracos — veja abaixo.

A linha de cada provedor mostra o nome da chave que o Freeway usa, e ao lado **Plano gratuito** ou **Paga**. **Default** é a chave de todas as instâncias que não têm outra. O Freeway também usa chaves sem marcação, por isso a linha pergunta de que tipo é a chave. **Abrir cofre** leva você até essa chave.

Cada provedor também tem um menu suspenso ao lado que controla como o Freeway o usa. Se você escolher uma instância, o Freeway usa essa e nenhuma outra. **Automático** usa primeiro a instância padrão do provedor, depois as que usam a chave **Default**, e nunca outra com chave própria. Se você escolheu uma chave para a instância padrão e essa chave está faltando, o Freeway deixa o provedor de fora até você adicioná-la. Se você adicionou uma chave só para o Freeway, a instância **NARN Freeway** está selecionada aqui. **Desativado** tira o provedor do conjunto por completo — sem desligar o módulo em nenhum outro lugar. O menu suspenso só orienta as escolhas automáticas do conjunto e é uma configuração da sua própria conta: uma regra de roteamento que aponta diretamente para o provedor continua usando-o, e qualquer outra pessoa que trabalhe nos seus projetos com o roteamento dela segue as próprias configurações do Freeway. Uma tradução ou revisão por IA em andamento deixa de usar um provedor recém-desativado a partir do lote seguinte; outras execuções já iniciadas podem terminar no modelo com que começaram. Voltar um provedor desativado para Automático (ou para uma instância nomeada) retoma exatamente de onde parou.

No **modo Simples** não há painel. Lá, o cartão **Provedor de tradução** na aba **Configuração** mostra quais provedores o Freeway usa e por que ele não pode usar uma chave.

O estado de um modelo é um destes:

* **Pronto** — utilizável agora.
* **Resfriando** — com limite de taxa por um instante; volta sozinho.
* **Esgotado por hoje** — a franquia diária acabou, e o painel mostra quando ela se renova.
* **Módulo desativado** — a chave está guardada, mas o módulo está desligado. O painel oferece ligá-lo.
* **Desativado para o Freeway** — você desativou este provedor para o conjunto pelo seu menu suspenso; o resto do módulo continua igual.
* **Sem chave** — aqui não há nenhuma chave que o Freeway possa usar.
* **Credenciais inválidas** — a chave foi recusada. Substitua a chave ou clique em **Tentar novamente**.
* **Deixado de fora** — o Freeway não pode usar a chave deste provedor. A linha do provedor diz por quê.

## Quando a cota gratuita acaba

Uma execução que esgota o conjunto não falha. Ela passa para **Aguardando cota gratuita**, guarda os pares que faltam e continua sozinha assim que a franquia de algum provedor se renova — dá para deixar e voltar depois.

Se preferir não esperar, abra a execução na aba [Atividade](guide:usage-activity) e use **Retomar agora com…** para terminar os pares restantes com um provedor pago, ou **Repetir pool gratuito** para tentar o conjunto de novo na hora.

## Quando só restam modelos mais fracos

Alguns textos precisam de um modelo mais forte do que os que ainda são gratuitos. Quando os modelos restantes ficam abaixo da qualidade de que uma execução precisa, a execução **pausa** e o cartão dela na aba [Atividade](guide:usage-activity) avisa, nomeando o melhor modelo restante e, quando consegue saber, mais ou menos quando modelos melhores vão liberar. Você pode continuar esperando, **Cancelar execução**, ou escolher **Continuar…** para terminar com os modelos de qualidade inferior; a escolha vale para o resto daquela execução, e as strings que ela produz ficam marcadas para você encontrá-las e revisá-las depois. Ative **Sempre continuar com modelos de qualidade inferior** no painel do Freeway para pular a pausa — as execuções terminam então sem perguntar, e essas strings continuam marcadas.

## Níveis de qualidade, e melhorar só o que precisa

Modelos gratuitos não são todos iguais, então cada um carrega um **nível de qualidade** de 1 a 4, sendo 4 o mais forte. Toda tradução registra o nível do modelo que a produziu, o que transforma o “traduzir tudo de graça” numa primeira passada aproveitável:

1. Inicie uma tradução no Freeway com chaves do plano gratuito selecionadas.
2. Na aba **Traduções**, filtre por **Abaixo do nível** para ver o que um modelo mais fraco resolveu.
3. Selecione essas entradas e use **Retraduzir abaixo do nível** para refazer só elas com um provedor melhor.

Assim, a retradução paga fica limitada às entradas que precisam dela.

## Onde mais o Freeway funciona

O Freeway não é só para tradução. Ele também está disponível como módulo para **revisão por IA**, **revisão de origem** e geração de **glossários** e **categorias** — em cada caso ele escolhe o melhor modelo gratuito para a tarefa e esconde os ajustes de modelo e esforço de raciocínio, já que não há o que escolher. Se o Freeway deixar de fora a chave de que precisaria, o diálogo diz por quê. Veja [Revisão por IA](guide:usage-ai-review), [Glossário](guide:usage-glossary) e [Categoria](guide:usage-category).
