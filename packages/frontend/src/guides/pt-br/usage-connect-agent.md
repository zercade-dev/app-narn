# Conectar um agente

## Visão geral

Se você trabalha com um agente de IA, como o Claude Code ou o Codex, pode conectá-lo ao NARN. Ele então traduz textos, cuida do seu glossário e cria projetos para você, e você revisa o trabalho dele aqui, como sempre.

O agente trabalha com o próprio modelo de IA. As chaves dos provedores no seu [cofre](guide:usage-vault) não são usadas, então o cofre pode continuar bloqueado.

## Conectando seu agente

1. Abra **Conectar um agente** na barra lateral e clique em **Criar chave**.
2. Dê um nome à chave e escolha o que o agente pode fazer, em quais projetos e por quanto tempo a chave funciona.
3. Clique em **Criar chave**. O NARN exibe a chave uma única vez.
4. Escolha seu programa e siga os passos dele. A chave já está preenchida.
5. Peça ao seu agente que mostre seus projetos do NARN. A janela indica **Conectado** assim que a primeira solicitação chega.

Crie uma chave para cada programa. Assim, você pode excluí-las separadamente.

## O que pedir

Use suas próprias palavras, por exemplo:

* “Mostre os meus projetos do NARN e o que ainda falta traduzir.”
* “Traduza para o francês os textos que faltam no meu projeto Island Quest.”
* “Confira as traduções em alemão do Island Quest e corrija os erros.”
* “Adicione os nomes dos meus personagens ao glossário do Island Quest.”

Para cada texto, seu agente recebe o contexto que você anotou e os termos correspondentes dos [glossários](guide:usage-glossary) ativados. Quanto mais você tiver preenchido ali, melhores ficam as traduções dele.

## O que o agente pode fazer

Ele sempre pode ler. O resto você decide ao criar a chave:

* **Traduzir textos** — escrever e corrigir traduções.
* **Editar glossário e contexto** — adicionar termos e anotar o que é bom saber sobre um texto.
* **Criar projetos e importar textos** — também permite alterar as configurações de um projeto.
* **Aprovar traduções** — marcar como revisadas as traduções de outras pessoas. Os textos que um agente escreveu sempre aguardam a revisão de uma pessoa.

Em um projeto que alguém compartilha com você, seu agente não pode fazer mais do que você.

## Conferindo o trabalho dele

* **Atividade** lista o que cada agente salvou, com o nome da chave dele. **Reverter** traz de volta os textos de antes, exceto os que alguém alterou ou aprovou depois.
* Tudo o que ele escreveu espera por você em **Revisão manual**.
* A aba [Backup](guide:usage-backup) tem uma cópia do projeto de antes de o agente importar textos ou alterar o glossário, o contexto ou as configurações.

## Prorrogando e excluindo uma chave

Uma chave deixa de funcionar quando o prazo dela acaba. **Prorrogar** dá mais tempo a ela, e seu agente continua com a mesma chave. **Excluir** faz a chave parar de funcionar imediatamente.

## O que seu agente vê

Seu agente lê os textos de todos os projetos que a chave dele alcança e os envia à empresa que opera o modelo dele. Isso inclui os textos que outras pessoas escrevem em projetos compartilhados.

<!-- local-only -->

## No seu próprio computador

Só programas no mesmo computador podem acessar a versão local, então seu agente também precisa rodar nele. Aqui a chave não protege nada, porque qualquer programa neste computador pode usar o NARN sem ela.

<!-- /local-only -->
