# crm-allaska

CRM de vendas da Allaska e ponto central das ferramentas de prospecção. É um kanban local que recebe sozinho os leads que responderam no WhatsApp e, do mesmo lugar, abre e monitora as outras ferramentas da agência.

## Problema

A prospecção acontecia em várias ferramentas separadas: busca de leads, disparo no WhatsApp, proposta, avaliação no Google, monitor de concorrentes. Quem respondia uma mensagem se perdia entre a conversa do WhatsApp e uma planilha, e cada ferramenta precisava ser aberta à mão.

## Solução

- **Kanban de vendas:** colunas de Lead até Fechado e Perdido, com arrastar e soltar, busca e estatísticas (ativos, em negociação, fechados).
- **Leads entram sozinhos:**
  - o vigia do WhatsApp (repositório `prospector`) manda para `POST /api/prospector/card` cada lead que respondeu;
  - o card tem id fixo por telefone (`zap-<telefone>`), então reenviar só atualiza, nunca duplica;
  - a coluna só é definida quando o card nasce, para não desfazer um card que eu arrastei;
  - card excluído fica registrado e só volta se o lead mandar mensagem depois da exclusão.
- **Responder do próprio card:** traz a resposta padrão do roteiro e envia pelo WhatsApp, sempre com clique humano. Se um disparo em massa estiver rodando, o envio espera ele terminar, para não digitar duas coisas ao mesmo tempo.
- **Lançador de ferramentas:** inicia cada ferramenta da Allaska com `spawn` e mostra quais estão no ar (ping nas portas a cada 30 s).

## Stack

Node.js · Express · HTML, CSS e JavaScript puro · dados em JSON local (`dados/`, fora do repositório porque tem contatos reais)

## Rodar

```bash
npm install
npm start        # http://localhost:5010
```

No Windows, `ABRIR CRM.bat` faz o mesmo.

Feito por [Diego de Moraes](https://www.linkedin.com/in/euudm) na [Allaska](https://github.com/euudm).
