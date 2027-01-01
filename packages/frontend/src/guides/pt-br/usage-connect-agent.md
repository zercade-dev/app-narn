# Conectar um agente

## Visão geral

Se você trabalha com um agente de IA, como o Claude Code ou o Codex, pode conectá-lo ao NARN. Ele então importa e traduz textos, cuida do seu glossário e cria projetos para você, e você revisa o trabalho dele como sempre.

O agente trabalha com o próprio modelo de IA. As chaves dos provedores no seu [cofre](guide:usage-vault) não são usadas, então o cofre pode continuar bloqueado.

Você decide quem traduz. Pode ser o seu agente, ou você traduz no NARN e o agente só mantém os textos de origem atualizados. As duas formas estão certas, veja mais abaixo **Duas formas de traduzir**.

Seu agente trabalha na versão local do NARN, no seu próprio computador. Se os seus projetos estiverem na versão web, todo mundo pode continuar trabalhando lá: a versão local mantém uma cópia sincronizada de cada projeto.

## Conectando seu agente

Seu agente pode fazer a maior parte disso para você. Diga a ele:

“Leia https://raw.githubusercontent.com/zercade-dev/app-narn/main/AGENT-SETUP.md e configure o NARN para mim passo a passo.”

Ele instala o NARN, se conecta e diz o que você precisa fazer. Se preferir fazer por conta própria:

1. Instale o NARN no computador em que seu agente roda. O guia [Uso com Docker](guide:usage-docker) explica como fazer isso.
2. Abra o NARN e escolha **Conectar um agente** na barra lateral.
3. Em **Configurar o seu agente**, escolha seu programa e siga os passos indicados. Para isso, você não precisa de chave.
4. Peça ao seu agente para mostrar seus projetos do NARN.

## Projetos da versão web

1. Na versão web, abra **Conectar um agente** e clique em **Criar chave**.
2. Dê um nome à chave e escolha o que ela permite, em quais projetos e por quanto tempo ela é válida.
3. Clique em **Criar chave** e copie o link, que o NARN exibe uma única vez.
4. No NARN do seu computador, abra **Conectar um agente**, cole o link em **Projetos da versão web** e clique em **Conectar**.

Agora seu agente também encontra esses projetos e obtém uma cópia de cada um assim que começa a trabalhar nele. Com **Obter cópia**, você também pode fazer isso.

Crie uma chave para cada computador. Assim, você pode excluí-las separadamente.

## O que uma chave permite

Toda chave permite ler. O resto você decide ao criá-la:

* **Traduzir textos**: escrever e corrigir traduções.
* **Editar glossário e contexto**: adicionar termos e anotar o que é bom saber sobre um texto.
* **Criar projetos e importar textos**: também permite alterar as configurações de um projeto.
* **Aprovar traduções**: para os textos que você revisa no seu computador. As ferramentas do NARN nunca permitem que um agente aprove o que um agente escreveu.

Em um projeto que alguém compartilha com você, uma chave só permite o que você também pode fazer lá.

Uma chave deixa de funcionar quando o prazo dela acaba. **Prorrogar** dá mais tempo a ela, e nada muda no seu computador. **Excluir** faz a chave parar de funcionar imediatamente.

## Como funciona a sincronização

* As traduções feitas no seu computador chegam à versão web em poucos segundos. O NARN também recebe o que outras pessoas alteraram lá.
* Em uma cópia, você pode alterar as traduções. O glossário, o contexto e as configurações só podem ser alterados na versão web. Seu agente pode fazer isso por você, se a chave permitir.
* Mesmo sem conexão, você pode continuar trabalhando. O NARN envia tudo assim que puder.
* **Parar de sincronizar** permite excluir a cópia ou mantê-la como um projeto independente.

## Quando outra pessoa altera a mesma tradução

Pode acontecer de alguém alterar uma tradução na versão web enquanto você ou seu agente a altera no seu computador. Nenhuma das duas se perde: por enquanto, vale a da versão web, e a sua fica guardada à parte, como um conflito.

* A linha acima do projeto mostra quantos conflitos há. Clique no número para ver as duas traduções, quem alterou a da versão web e quando. Depois, escolha qual fica.
* Você também pode resolver os conflitos com a ajuda do seu agente. Ele mostra cada um e faz o que você decidir.

## Duas formas de traduzir

As duas estão certas. Escolha a que preferir ou use as duas, por exemplo, para idiomas diferentes.

### Seu agente traduz

Peça as traduções a ele. Ele usa o próprio modelo de IA, o contexto que você anotou e os seus glossários, e você revisa o resultado.

### Você traduz no NARN

Seu agente só mantém os textos de origem atualizados. Peça a ele para importar seus textos novos e alterados. Quem traduz é você:

* **Com um provedor que você configurou**: abra **Traduções**, selecione os textos e clique em **Traduzir as selecionadas**. Em um projeto novo, o NARN Freeway traduz com suas chaves do plano gratuito. Para usar outro provedor, clique em **Alterar** na janela que se abre. No modo **Avançado**, você o escolhe na aba [Roteamento](guide:usage-routing). Seu agente não pode usar esses provedores, então quem inicia a tradução é você.
* **Com outras pessoas**: [compartilhe o projeto](guide:usage-share-project) na versão web e escolha os idiomas que cada uma pode editar.
* **Manualmente**: abra **Traduções**, clique em uma célula, escreva o texto e salve.

Quando terminar, avise seu agente. Ele busca as traduções, confere tudo se você quiser e salva um arquivo para o jogo.

Se o projeto estiver na versão web, você também pode traduzir lá. Para a importação, a chave do agente precisa permitir **Criar projetos e importar textos**.

## O que pedir

Use suas próprias palavras, por exemplo:

* “Mostre os meus projetos do NARN e o que ainda falta traduzir.”
* “Traduza para o francês os textos que faltam no meu projeto Island Quest.”
* “Importe texts.csv para o Island Quest. Os textos novos eu traduzo.”
* “Confira as traduções em alemão do Island Quest e corrija os erros.”
* “Adicione os nomes dos meus personagens ao glossário do Island Quest.”
* “Há conflitos no Island Quest? Mostre as duas traduções.”

Para cada texto, seu agente recebe o contexto que você anotou e os termos correspondentes dos [glossários](guide:usage-glossary) ativados. Quanto mais você tiver preenchido ali, melhores ficam as traduções dele.

## Conferindo o trabalho dele

* **Atividade** lista o que cada agente fez. **Reverter** traz de volta os textos de antes e retira as aprovações dele, exceto nos textos que alguém alterou ou aprovou depois.
* Tudo o que ele escreveu espera por você em **Revisão manual**, no seu computador e na versão web. Se essa aba não aparecer, mude antes para **Avançado**.
* Na versão web, o sino avisa você quando seu agente sincroniza um projeto e quando alguém usa sua chave para obter uma cópia de um projeto.
* Antes de um agente importar textos ou alterar o glossário, o contexto ou as configurações, o NARN cria um [backup](guide:usage-backup). Os backups de um projeto da versão web ficam na própria versão web.

## Compartilhando um projeto que só está no seu computador

Outras pessoas só podem abrir projetos da versão web. Por isso, seu projeto precisa ir para lá primeiro:

1. No seu computador, abra a aba **Backup** do projeto, clique em **Criar backup** e baixe o arquivo. O NARN pede a senha do seu [cofre](guide:usage-vault). Se você ainda não tiver uma, crie uma agora.
2. Na versão web, abra a aba **Backup**, escolha o arquivo em **Restauração a partir de backup** e clique em **Restaurar**. Se essa seção não aparecer, mude antes para **Avançado**. Lá você pode [compartilhar o projeto](guide:usage-share-project).
3. No seu computador, use **Obter cópia**, na página **Conectar um agente**, para trazer uma cópia do projeto.

A partir daí, trabalhe na cópia. Você a reconhece pela pequena nuvem ao lado do nome. Seu projeto antigo continua no computador, com o mesmo nome. Exclua-o se não precisar mais dele.

## O que seu agente vê

Seu agente pode ler os textos de todos os projetos que estão no NARN do seu computador e dos que sua chave abre na versão web. Ele envia o que lê à empresa que opera o modelo dele. Isso inclui os textos que outras pessoas escrevem em projetos compartilhados. Se um texto estiver em conflito, ele também fica sabendo quem o alterou na versão web e quando.
