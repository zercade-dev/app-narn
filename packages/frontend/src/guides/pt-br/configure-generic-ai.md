# Módulo Generic AI

## Visão geral

O módulo **Generic AI** se conecta a qualquer API compatível com a OpenAI — um
provedor hospedado ou um servidor rodando localmente (por exemplo, Ollama, LM
Studio, vLLM). Sua chave é armazenada no cofre de credenciais.

**A chave de API é opcional.** Ela só importa para endpoints que exigem autenticação (a maioria dos provedores pagos na nuvem). Um servidor local como o Ollama ou o LM Studio não precisa de chave.

## Adicione sua chave ao cofre de credenciais

As credenciais dos provedores vivem em um **cofre de credenciais** criptografado,
não em configuração em texto simples. Você desbloqueia o cofre uma vez por
sessão com uma senha.

1. Abra a **Configuração global** na barra lateral.
2. Se você ainda não configurou o cofre, crie-o: escolha uma senha do cofre (você vai reutilizá-la a cada sessão) e desbloqueie-o.
3. Em **Ativar um módulo**, selecione **Generic AI**. Quando falta uma chave necessária, o editor do cofre abre direto na chave correspondente — caso contrário, clique em **Gerenciar** ao lado do seu cofre. Se você não precisa de chave, é só fechá-lo.
4. Se o seu endpoint precisa de uma chave, adicione-a no cofre: escolha **Avançado**, clique em **Adicionar chave** se nenhum campo estiver aberto, cole sua chave, clique em **Adicionar**, digite a sua **senha do cofre** e clique em **Salvar**.

## Rode mais de um endpoint com instâncias

O Generic AI é compatível com **instâncias nomeadas**, para você registrar vários endpoints lado a lado (por exemplo, um provedor na nuvem e um servidor local). Depois de configurar o Generic AI, escolha-o de novo na lista **Ativar um módulo** da Configuração global (marcado com *adicionar outra*), ou clique em **Adicionar instância** (+) no cartão dele. No campo **Chave** você escolhe qual chave uma instância usa. Se um endpoint precisa de uma chave diferente da do primeiro, escolha **Adicionar uma nova chave** ali. Caso contrário, a instância usa a sua chave **Default**.

## Escolha o endpoint e o modelo

Defina a URL base e o modelo do módulo (ou de cada instância) em suas
configurações na Configuração global, depois escolha o modelo por projeto na
aba **Configuração**. As **regras de roteamento** na aba Roteamento decidem
qual módulo ou instância trata cada idioma.

## Obtenha as credenciais

Para um **servidor local** (Ollama, LM Studio, vLLM), nenhuma conta ou chave é necessária — apenas a URL base (por exemplo, `http://localhost:11434/v1`).

Se o NARN roda no **Docker**, `localhost` é o contêiner, e não o seu computador. Use `http://host.docker.internal:11434/v1` no lugar e ative **Allow insecure HTTP**. Consulte [Uso com Docker](guide:usage-docker) para ver os detalhes, inclusive para Linux.

Para um **provedor pago**, os passos dependem do provedor: crie uma conta,
obtenha a URL base da API e a chave, e confirme que o endpoint fala o formato
de chat-completions da OpenAI antes de inserir a chave no cofre.
