# Cofre de credenciais

## Visão geral

As chaves de API dos provedores nunca ficam em arquivos de configuração em
texto simples nem em variáveis de ambiente. Elas vivem no **cofre de
credenciais** — um armazenamento criptografado que precisa ser desbloqueado
antes que qualquer tradução ou revisão por IA possa usar uma credencial. Você
desbloqueia uma vez por sessão do navegador; as credenciais são
descriptografadas apenas em memória.

<!-- local-only -->
## Cofre de senha (self-hosted)

Em uma instalação self-hosted, o cofre é um arquivo local criptografado. O primeiro desbloqueio o cria: a senha que você escolhe se torna a senha do cofre, e toda credencial que você salva recriptografa o arquivo. A senha deve ter pelo menos 12 caracteres e incluir uma letra maiúscula, uma minúscula, um número e um caractere especial. A senha em si nunca é armazenada — sem ela, o arquivo não pode ser descriptografado. Desbloqueie pela **Configuração global**, ou por qualquer cartão *Cofre bloqueado*.
<!-- /local-only -->

## Cofre vinculado ao dispositivo (nuvem)

Na versão em nuvem, o cofre é armazenado **criptografado no servidor**, e
descriptografá-lo exige dois fatores:

- Sua **senha** — nunca armazenada em nenhum lugar, nem no servidor, nem no dispositivo.
- Uma **segunda chave** — gerada no seu navegador quando você configura o cofre nele, e mantida somente nesse navegador.

Quando você desbloqueia, os dois fatores trafegam pela conexão criptografada e são combinados no lado do servidor para derivar a chave de descriptografia **em memória, só durante a sua sessão**. Nem os fatores nem a chave derivada são jamais gravados no armazenamento do servidor — o que fica armazenado é só o cofre criptografado em si. Assim, os dados armazenados no servidor sozinhos não conseguem revelar suas credenciais, e uma senha vazada sozinha também não basta: desbloquear também exige o navegador que tem a segunda chave.

Se o NARN mostrar um botão **Ir para a página do cofre** em vez de um campo de senha, você está no cofre vinculado ao dispositivo. Na página do cofre você o configura e desbloqueia, adiciona, muda e remove chaves, e troca a senha do cofre.

## Simples e Avançado

Há duas visões das suas chaves. O cofre abre no modo que você usa no NARN. No cofre, você pode alternar entre **Simples** e **Avançado** a qualquer momento.

- **Simples** mostra uma chave por provedor. Para o Gemini e o Groq, você também pode adicionar uma chave gratuita que só o [NARN Freeway](guide:usage-freeway) usa. Isso basta para a maioria das pessoas.
- **Avançado** mostra todas as chaves de cada provedor, com o nome e a marcação, e quais instâncias as usam. Você precisa dele se quiser várias chaves de um provedor, por exemplo uma por conta.

<!-- local-only -->

O GitHub Copilot e o Generic AI só aparecem em **Avançado**.

<!-- /local-only -->

Adicione, mude ou remova quantas chaves quiser. Depois digite a sua **senha do cofre** e clique em **Salvar**. Antes disso, nada é salvo.

## Qual chave uma instância usa

**Default** é a chave que todas as instâncias de um provedor usam, a menos que você escolha outra para elas. Ela se chama **Default** até você dar outro nome a ela. Se você só tem uma chave de um provedor, não precisa escolher nada.

A chave de uma instância é escolhida na **Configuração global**, no campo **Chave**. Ele está no formulário que abre quando você clica em **Adicionar instância** e, depois, nas configurações da instância. Se a chave ainda não está no seu cofre, escolha **Adicionar uma nova chave**. Para isso, o cofre precisa estar desbloqueado.

Se você remover uma chave que uma instância usa, essa instância fica sem chave até você adicionar a chave dela de novo ou escolher outra. Ela nunca muda para **Default** sozinha.

As instâncias de versões anteriores mantêm a chave que tinham. Se uma instância tinha uma chave própria, escolha essa chave uma vez no campo **Chave**, mesmo que ela já esteja selecionada. A partir daí, a instância usa só essa chave. Sem isso, ela pode usar **Default** onde a chave própria não está salva, por exemplo em outro dispositivo. Se **Default** for paga, você paga por isso.

## Nomes e marcações

Você pode dar um nome a cada chave, por exemplo, para distinguir duas chaves do mesmo provedor. A marcação é **Plano gratuito** ou **Paga**. Você a escolhe quando adiciona uma chave. Se um provedor não tem plano gratuito, **Paga** já vem selecionada. Depois, você pode mudar o nome e a marcação sem digitar a chave de novo. As chaves do DeepL não precisam de marcação: as gratuitas terminam em “:fx”, e o NARN se baseia nisso.

O [NARN Freeway](guide:usage-freeway) não mexe nas chaves marcadas como **Paga**. O OpenRouter é a exceção, porque o Freeway só usa os modelos gratuitos dele, que não custam nada, seja qual for a chave. A marcação só vale para o Freeway: se você escolher o próprio provedor, a chave dele é usada e, se ela for paga, você paga.

As chaves de versões anteriores podem não ter marcação. O Freeway também pode usá-las e, se uma delas for paga, você paga. Por isso, dê uma marcação a todas as chaves.

## Vários dispositivos (nuvem)

Na versão em nuvem, cada navegador e cada dispositivo tem um cofre próprio, com uma senha própria. Uma chave fica salva só no dispositivo em que você a adicionou. Em um dispositivo novo, você começa com um cofre vazio e adiciona suas chaves lá de novo. Suas instâncias e suas escolhas para o NARN Freeway são iguais em todos os dispositivos.

Por isso, a chave de uma instância pode estar em um dispositivo e não em outro. No campo **Chave** você vê então **Falta neste dispositivo** ou **Ainda não adicionada**. Em **Avançado**, a página do cofre diz o nome das instâncias sem a chave própria. Clique em **Adicionar chave** e digite a chave lá.

Se você remover a chave própria de uma instância em um dispositivo, a instância também fica sem chave nos seus outros dispositivos, a menos que a chave esteja salva lá. Ela não usa mais **Default** lá, mesmo que usasse antes.

Se faltar a chave do NARN Freeway, o Freeway deixa o provedor de fora neste dispositivo. A página do cofre avisa e mostra **Adicionar chave gratuita**. Em **Automático**, o Freeway também deixa o provedor de fora se você escolheu uma chave para a instância padrão e essa chave está faltando neste dispositivo.

Se você esqueceu a senha de um dispositivo, ou o navegador dele perdeu a segunda chave, você pode recomeçar do zero nesse dispositivo:

- Todas as chaves salvas para esse dispositivo são excluídas, e você escolhe uma nova senha do cofre.
- Seus outros dispositivos mantêm as chaves e as senhas deles.
- Seus projetos e suas instâncias continuam.
- As instâncias de versões anteriores que tinham uma chave própria podem passar a usar **Default**. Confira o campo **Chave** delas antes de traduzir. Se **Default** for paga, você paga por isso.

O botão **Excluir todas as chaves** na página do cofre é diferente: ele exclui suas chaves de todos os seus dispositivos.

## Bom saber

- Ninguém pode recuperar uma senha do cofre perdida. Você precisa configurar o cofre de novo e adicionar suas chaves de novo. Na versão em nuvem, isso só vale para o dispositivo cuja senha você perdeu.
- Qualquer coisa que o app registra em log passa por um filtro que remove dados sensíveis, então valores de credenciais nunca aparecem nos logs.
