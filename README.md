# API SRAG Sergipe

API com os casos de **Síndrome Respiratória Aguda Grave (SRAG)** dos moradores de **Sergipe**, por município, de **2019 até hoje**. Com ela dá para comparar o período da pandemia com os anos seguintes, no estado inteiro ou em cada uma das 75 cidades. Os dados vêm dos microdados abertos do **SIVEP-Gripe**, que o Ministério da Saúde publica no [OpenDataSUS](https://dadosabertos.saude.gov.br/dataset/srag-2019-a-2026).

> A versão 2 cobria só Lagarto-SE e está no histórico do git. A versão 1 (COVID-19 e vacinação, com MongoDB e Redis) vai até o commit `9dc3187`.

## Como funciona

```
                    ┌──────────────────────────────────────────┐
 OpenDataSUS  ────► │ npm run sync  (GitHub Actions, 2x ao dia)│
 CSV nacional       │  1. descobre o CSV mais recente do ano   │
 ~50 MB a 1,8 GB    │  2. lê em streaming, sem carregar tudo   │
 por ano            │  3. mantém só residentes de Sergipe      │
                    │  4. converte os códigos do dicionário    │
                    └───────────────────┬──────────────────────┘
                                        │ grava
                                        ▼
                         MongoDB Atlas M0 (grátis)
                         casos · fontes · sincronizacoes
                                        ▲
                                        │ consulta e agrega (usuário só leitura)
                    ┌───────────────────┴──────────────────────┐
                    │ API Express na Vercel (grátis)           │
                    │ /v1/srag/... · /v1/municipios · /docs    │
                    └───────────────────┬──────────────────────┘
                                        │ respostas guardadas por até 1 h
                                        ▼
                                   CDN da Vercel
```

- **Povoar (uma vez, na sua máquina):** `npm run povoar` importa de 2019 até o ano atual para o MongoDB.
- **Verificação (GitHub Actions):** compara o arquivo de cada ano com o que está registrado na coleção `fontes` e só baixa os anos que mudaram. Sem arquivo novo, a execução leva poucos segundos.
- **O ano inteiro é substituído** quando muda, numa **transação**, porque o Ministério revisa casos antigos (classificação final, evolução) e às vezes republica anos "congelados". A API nunca vê um ano pela metade.
- **Cada ano registra o escopo e a versão da importação.** Se a forma de ler os dados mudar, o ano é reimportado mesmo que o arquivo do Ministério seja o mesmo.
- **As contagens são feitas no banco.** Resumos, séries, comparativos e casos por cidade usam agregações do MongoDB, e não carregam os casos na API. A CDN da Vercel guarda as respostas por até 1 hora (os dados mudam no máximo duas vezes por dia), o que mantém o uso do Atlas baixo.
- **Antes da primeira importação**, as rotas de dados respondem `503` com `Retry-After`, em vez de devolver listas vazias.

### Quando o OpenDataSUS recusa a conexão

O site do OpenDataSUS recusa, de forma intermitente, conexões vindas de fora do Brasil, como as das máquinas do GitHub Actions, que ficam nos EUA. Os CSVs em si ficam no S3 da AWS e continuam acessíveis; o problema é só a página que diz qual é o arquivo mais recente. Por isso a sincronização descobre os arquivos nesta ordem:

1. **Página oficial do OpenDataSUS**, direto.
2. **Índice pela API:** a rota `/v1/fonte/arquivos` da própria API lê a mesma página oficial. A API roda na Vercel em São Paulo (`gru1`, definido no [vercel.json](vercel.json)), com IP brasileiro. Configurado em `OPENDATASUS_INDICE_URL`; no workflow, o padrão é a API em produção. Só são aceitos links com o formato dos arquivos oficiais no S3 do Ministério.
3. **Busca no armazenamento:** último recurso. Testa os nomes no padrão `INFLUDaa-DD-MM-AAAA.csv`, dia a dia, a partir da data do arquivo que já está no banco.
- **Sem `MONGO_URI`**, tudo funciona em memória, com cache em `./data`. É o modo usado nos testes e para desenvolver sem banco.

## Rodando localmente

Requer Node.js 24.

```bash
npm install
cp .env.example .env     # coloque a MONGO_URI (ou deixe vazia para usar memória)
npm run dev              # servidor com recarga automática
```

Abra http://localhost:3333/docs para ver a documentação interativa (Swagger).

| Comando | O que faz |
|---|---|
| `npm run povoar` | Importa de 2019 até o ano atual. Só baixa os anos que ainda não estão no banco, que mudaram ou que foram importados com outra versão |
| `npm run sync` | Sincroniza os anos de `ANOS` (`-- --forcar` reimporta mesmo sem arquivo novo; `-- --anos=2024,2025` escolhe os anos) |
| `npm test` | Roda os testes (vitest, com um MongoDB real em memória) |
| `npm run typecheck` | Checa os tipos do TypeScript |
| `npm run build` / `npm start` | Compila e roda o servidor de produção (fora da Vercel) |

## Endpoints

| Método | Rota | Descrição |
|---|---|---|
| GET | `/v1/srag/casos` | Lista paginada de casos (`pagina`, `limite` ≤ 100, `ordem`) |
| GET | `/v1/srag/casos/:id` | Um caso, pelo número da notificação |
| GET | `/v1/srag/resumo` | Totais: casos, internações, UTI, óbitos e distribuições |
| GET | `/v1/srag/semanas` | Série por semana epidemiológica, com média móvel (`janela`) |
| GET | `/v1/srag/anos` | Uma linha por ano, com comparação ao ano anterior. O ano corrente é comparado com as mesmas semanas do ano anterior |
| GET | `/v1/srag/municipios` | **Casos por cidade:** os 75 municípios (inclusive os sem casos), com totais e participação no estado. `ordem`: `casos`, `obitos`, `uti` ou `nome` |
| GET | `/v1/municipios` | Lista dos 75 municípios de Sergipe, com código IBGE e apelido para URL |
| GET | `/v1/municipios/:municipio` | Um município, com links para os dados dele |
| GET | `/v1/srag/dicionario` | Significado de cada valor usado nas respostas |
| GET | `/v1/fonte` | Arquivo usado para cada ano, data de publicação e status da sincronização |
| GET | `/v1/fonte/arquivos` | Lê agora a página oficial do OpenDataSUS e devolve o arquivo mais recente de cada ano |
| GET | `/health` | Saúde da API: `200` se ok ou degradada, `503` se indisponível |
| GET | `/status` | Página de status (HTML) com dados, sincronização e métricas |
| GET | `/status.json` | As mesmas informações de `/status`, em JSON |
| POST | `/v1/admin/sincronizar` | Força a sincronização (requer `Authorization: Bearer <ADMIN_TOKEN>`). Só existe quando a API roda como servidor; na Vercel, use o botão *Run workflow* do GitHub Actions |

### Filtros

Valem em `/casos`, `/resumo` e `/municipios`. Em `/semanas` e `/anos`, valem todos menos os de período.

- **`municipio`:** município de residência. Aceita o nome com ou sem acento (`Nossa Senhora do Socorro`), o apelido (`nossa-senhora-do-socorro`) ou o código IBGE de 6 ou 7 dígitos (`280350` ou `2803500`). Município de fora de Sergipe gera erro `400`.
- **Período:** `ano`, `semanaInicio`, `semanaFim`, `dataInicio`, `dataFim` (datas no formato AAAA-MM-DD).
- **Características do caso:** `classificacao`, `evolucao`, `sexo`, `faixaEtaria`, `agente`, `hospitalizado`, `uti`.

Filtros de lista aceitam vários valores separados por vírgula.

### Exemplos

```bash
# Casos por cidade em 2026, da que tem mais casos para a que tem menos
curl "localhost:3333/v1/srag/municipios?ano=2026"

# Cidades com mais óbitos por SRAG em 2021
curl "localhost:3333/v1/srag/municipios?ano=2021&ordem=obitos"

# Resumo de Lagarto em 2026
curl "localhost:3333/v1/srag/resumo?municipio=lagarto&ano=2026"

# Pandemia vs. hoje, em Aracaju e Nossa Senhora do Socorro juntas, só covid-19
curl "localhost:3333/v1/srag/anos?municipio=aracaju,nossa-senhora-do-socorro&classificacao=covid19"

# Série semanal de Sergipe em 2026, com média móvel de 4 semanas
curl "localhost:3333/v1/srag/semanas?ano=2026&janela=4"

# Óbitos por SRAG em Itabaiana em 2025
curl "localhost:3333/v1/srag/casos?municipio=itabaiana&ano=2025&evolucao=obito"
```

### Coleção do Insomnia

O arquivo [insomnia.json](insomnia.json) tem todas as rotas, organizadas em pastas e com exemplos de filtros. Para importar: **Insomnia → Import → From File → `insomnia.json`**.

Nos ambientes **Local** e **Vercel**, ajuste as variáveis:

- `base_url`: endereço da API
- `municipio`: cidade usada nas requests da pasta "Municípios" (padrão: `lagarto`)
- `ano`: ano usado nas requests de exemplo
- `admin_token`: o mesmo `ADMIN_TOKEN` do `.env` (só no modo servidor)
- `caso_id`: id usado na request "Caso por id"

Erros seguem sempre o mesmo formato:

```json
{ "erro": { "codigo": "PARAMETROS_INVALIDOS", "mensagem": "...", "detalhes": [] } }
```

## Observabilidade

### Página de status

Abra **http://localhost:3333/status** no navegador. A página recarrega sozinha a cada 30 s e mostra:

- **Saúde:** *Operacional*, *Degradado* ou *Indisponível*, com o motivo.
- **Dados carregados:** arquivo do Ministério usado em cada ano, data de publicação, data de importação e número de casos.
- **Sincronização:** resultado da última execução por ano, último sucesso, próxima verificação e histórico.
- **Requisições por rota:** total, erros 4xx e 5xx, tempo médio e p95.
- **Processo:** tempo no ar e memória.
- **Infraestrutura e monitoramento:** armazenamento usado e integrações ativas.

Para usar em scripts, as mesmas informações saem em JSON em `/status.json`.

As métricas de requisições ficam em memória e zeram quando o servidor reinicia. Na Vercel, valem só para a instância que respondeu, porque podem existir várias e elas reiniciam. Dados, sincronização e saúde vêm do banco e são sempre os mesmos.

### Regras do `/health`

| Status | HTTP | Quando |
|---|---|---|
| `ok` | 200 | Dados carregados e sincronização em dia |
| `degradado` | 200 | A última sincronização falhou, mas ainda há uma bem-sucedida dentro do limite. Os dados servidos continuam válidos |
| `indisponivel` | 503 | Nenhum dado carregado, ou nenhuma sincronização bem-sucedida há mais de `SAUDE_MAX_HORAS_SEM_SYNC` horas (padrão: 36) |

O histórico de sincronizações fica gravado no banco, por isso a API na Vercel enxerga as execuções feitas pelo GitHub Actions. O limite de 36 h, com sincronização duas vezes ao dia, tolera várias falhas seguidas do OpenDataSUS antes de acusar indisponibilidade. Se mudar o workflow para semanal, use `SAUDE_MAX_HORAS_SEM_SYNC=192`. Com `0`, o prazo não é cobrado.

### Alertas externos (gratuitos e opcionais)

Todos são opcionais: sem as variáveis no `.env`, a API funciona igual.

**UptimeRobot ou Better Stack (API fora do ar).** Não exige código.
1. Crie um monitor HTTP para `https://<seu-domínio>/health`.
2. Configure o alerta para qualquer resposta diferente de 2xx.

**Healthchecks.io (sincronização parou).**
1. Crie um check com *Period* de 12 horas e *Grace* de cerca de 2 h.
2. Cadastre a URL de ping como segredo `HEALTHCHECKS_URL` no GitHub.

A cada execução, o job avisa o início (`/start`), o sucesso ou a falha (`/fail`), com o resultado de cada ano no corpo. Você recebe alerta se a sincronização falhar ou se parar de rodar.

**Sentry (erros).**
1. Crie um projeto Node.js.
2. Copie o DSN para `SENTRY_DSN`, na Vercel e como segredo no GitHub.

São enviados os erros 500 (com método e rota) e as falhas de sincronização. Erros de validação (400) e de recurso inexistente (404) não são enviados.

## Publicando de graça: MongoDB Atlas + GitHub Actions + Vercel

Nada aqui exige cartão de crédito.

### 1. MongoDB Atlas

1. Crie uma conta em [mongodb.com/atlas](https://www.mongodb.com/atlas) e um cluster **M0 (Free)**.
2. Em **Database Access**, crie dois usuários com senhas fortes:
   - `srag-sync` com o papel **readWrite** no banco `srag_sergipe`, para o povoamento e o GitHub Actions;
   - `srag-api` com o papel **read** no banco `srag_sergipe`, para a Vercel.
3. Em **Network Access**, libere `0.0.0.0/0`. A Vercel e o GitHub Actions não têm IP fixo, por isso as senhas fortes e o usuário só de leitura importam.
4. Em **Connect → Drivers**, copie a string de conexão, `mongodb+srv://...`.

### 2. Povoar o banco (uma vez, na sua máquina)

No `.env`, coloque a string do usuário `srag-sync`:

```bash
MONGO_URI=mongodb+srv://srag-sync:<senha>@cluster0.xxxxx.mongodb.net/?retryWrites=true&w=majority
MONGO_DB=srag_sergipe
```

```bash
npm run povoar
```

O script baixa os arquivos nacionais de 2019 até hoje, que somam alguns GB (só o de 2021 tem 1,8 GB), e grava apenas os casos de residentes em Sergipe: algumas dezenas de milhares de casos, poucas dezenas de MB no banco. O tempo depende da sua internet; conte com algo entre 30 minutos e 1 hora. Se cair no meio, rode de novo; os anos já importados são pulados. No fim, a tabela mostra quantos casos entraram por ano.

### 3. GitHub Actions (atualização automática)

Em **Settings → Secrets and variables → Actions** do repositório:

| Tipo | Nome | Valor |
|---|---|---|
| Secret | `MONGO_URI` | string do usuário `srag-sync` |
| Secret | `HEALTHCHECKS_URL` | (opcional) URL de ping do Healthchecks.io |
| Secret | `SENTRY_DSN` | (opcional) DSN do Sentry |
| Variable | `MONGO_DB` | (opcional) nome do banco, se não for `srag_sergipe` |

O workflow [.github/workflows/sincronizar.yml](.github/workflows/sincronizar.yml):
- **Roda duas vezes por dia, às 06:23 e às 18:23 (horário de Brasília).** O GitHub pode atrasar ou descartar execuções agendadas em horários de pico, principalmente na virada da hora; por isso os minutos "quebrados" e as duas execuções. Para semanal, deixe só uma linha com `'23 9 * * 1'` e ajuste `SAUDE_MAX_HORAS_SEM_SYNC=192`.
- **Pode ser disparado à mão** em **Actions → Sincronizar dados SRAG → Run workflow**, com a opção de reimportar tudo.
- **Mantém o próprio agendamento ativo.** O GitHub desativa agendamentos de repositórios públicos após 60 dias sem commits, e o último passo do job reativa o workflow pela API a cada execução.

Em repositório público, os minutos do GitHub Actions são ilimitados.

### 4. Vercel (API)

1. Em [vercel.com](https://vercel.com), entre com o GitHub e importe este repositório. A Vercel detecta o Express sozinha pela entrada [index.ts](index.ts).
2. Em **Settings → Environment Variables**, cadastre:

| Nome | Valor |
|---|---|
| `MONGO_URI` | string do usuário **`srag-api`** (só leitura) |
| `MONGO_DB` | `srag_sergipe` |
| `NODE_ENV` | `production` |
| `TRUST_PROXY` | `1` |
| `SENTRY_DSN` | (opcional) |

3. Faça o deploy. A API fica em `https://<projeto>.vercel.app`, com HTTPS. A cada push na branch principal, ela é publicada de novo.

O [vercel.json](vercel.json) fixa a região das funções em São Paulo (`gru1`). Assim a API usa IP brasileiro e consegue ler a página do OpenDataSUS quando o GitHub Actions não consegue. A região aparece em `/status`.

O plano Hobby da Vercel é gratuito para uso pessoal e não comercial. Na Vercel, a API não sincroniza nem grava nada; quem faz isso é o GitHub Actions.

### Rodando como servidor comum

Fora da Vercel, `npm run build && npm start` sobe a API como um processo normal, que também sincroniza sozinho a cada `SYNC_INTERVALO_HORAS`. Atrás de um proxy reverso na mesma máquina, use `HOST=127.0.0.1` e `TRUST_PROXY=loopback`.

## Configuração (`.env`)

Veja todas as opções comentadas em [.env.example](.env.example). As principais:

| Variável | Padrão | Descrição |
|---|---|---|
| `MONGO_URI` | vazio | String de conexão do MongoDB. Vazio = memória + cache em `./data` |
| `MONGO_DB` | `srag_sergipe` | Nome do banco |
| `ANOS` | ano atual e anterior | Anos sincronizados: `2019-atual`, `2024,2025`... (`npm run povoar` usa `2019-atual`) |
| `PORT` | `3333` | Porta HTTP |
| `HOST` | todas | Interface de rede |
| `TRUST_PROXY` | vazio | Proxies confiáveis para obter o IP real do visitante (Vercel: `1`; proxy local: `loopback`). `true` é recusado |
| `SYNC_INTERVALO_HORAS` | `12` | Só no modo servidor: intervalo para procurar arquivos novos (`0` desativa) |
| `ADMIN_TOKEN` | vazio | Só no modo servidor: habilita `POST /v1/admin/sincronizar` (mínimo de 24 caracteres) |
| `SAUDE_MAX_HORAS_SEM_SYNC` | `36` | Horas sem sincronização bem-sucedida até `/health` responder 503 (`0` = não cobrar) |
| `HEALTHCHECKS_URL` | vazio | URL de ping do Healthchecks.io |
| `SENTRY_DSN` | vazio | DSN do projeto no Sentry |
| `OPENDATASUS_INDICE_URL` | vazio | Endereço de `/v1/fonte/arquivos` de uma API rodando no Brasil, usado quando a página do OpenDataSUS recusa a conexão |

## Sobre os dados

- **O que conta como caso:** SRAG hospitalizado ou óbito por SRAG, notificado no SIVEP-Gripe, de pacientes que **moram** em Sergipe. O município de cada caso é o de **residência**; o de notificação ou de internação pode ser outro (muitos casos do interior são atendidos em Aracaju). Residentes de outros estados atendidos em Sergipe não entram.
- **Municípios:** a lista dos 75 municípios e seus nomes oficiais vêm do IBGE. O SIVEP-Gripe usa o código IBGE de 6 dígitos (sem o dígito verificador); a API aceita os dois formatos.
- **O que é "ano":** o ano do arquivo do Ministério, que corresponde ao ano epidemiológico da data dos primeiros sintomas.
- **Comparando anos:** em `/v1/srag/anos`, os anos fechados são comparados pelo total. O ano corrente é comparado com **as mesmas semanas** do ano anterior, porque a SRAG é sazonal e comparar meio ano com um ano inteiro distorceria o resultado. Em 2020 e 2021, a maior parte dos casos é covid-19; use `classificacao=covid19` para isolar.
- **Semana epidemiológica:** a API calcula a semana a partir da data de início dos sintomas, pelo calendário oficial (domingo a sábado; a semana 1 é a que contém 4 de janeiro). A coluna `SEM_PRI` do arquivo de 2026 vem **adiantada em uma semana**: 04/01/2026 aparece como SE 02, mas pelo calendário oficial é a SE 01. Por isso a API não usa essa coluna.
- **Códigos com decimal:** nos arquivos de 2019 e 2020, vários códigos vêm como `5.0` em vez de `5`. A leitura normaliza esses valores.
- **Atraso de notificação:** as últimas semanas sempre aparecem com menos casos do que terão depois. Os casos `em_investigacao` (sem classificação final) e `em_aberto` (sem evolução) são atualizados nas semanas seguintes.
- **Privacidade:** data de nascimento, ocupação, lotes de vacina e campos de texto livre **não são importados**.
- **Fonte:** Ministério da Saúde, SIVEP-Gripe, via OpenDataSUS. O [dicionário de dados](https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/SRAG/dicionario-de-dados-2019-a-2025.pdf) descreve cada variável original. Lista de municípios: [IBGE](https://servicodados.ibge.gov.br/api/v1/localidades/estados/28/municipios).

## Estrutura

```
index.ts                          # entrada da Vercel (modo serverless, só leitura)
src/
├── config/env.ts                 # variáveis de ambiente validadas (zod)
├── shared/                       # logger, erros, semana epidemiológica
├── modules/territorio/sergipe.ts # os 75 municípios de Sergipe (IBGE) e a busca por nome ou código
├── modules/srag/
│   ├── srag.codes.ts             # códigos do dicionário de dados → valores da API
│   ├── srag.mapper.ts            # linha do CSV → CasoSrag (e versão da importação)
│   ├── srag.estatisticas.ts      # contagens em memória e pipelines de agregação do MongoDB
│   ├── srag.repository.ts        # interface SragRepository + implementação em memória
│   ├── srag.mongo.repository.ts  # implementação no MongoDB (transações, índices e agregações)
│   ├── srag.service.ts           # resumo, série semanal, comparativo anual e casos por município
│   ├── srag.schemas.ts           # validação dos parâmetros
│   ├── srag.controller.ts
│   └── srag.routes.ts
├── modules/sistema/              # /health, /status, /v1/fonte, /v1/admin e estado dos dados
├── observability/                # métricas, saúde, página de status, Healthchecks.io e Sentry
├── ingestion/
│   ├── opendatasus.client.ts     # descobre e baixa os CSVs, retomando downloads interrompidos
│   ├── csv-ingestor.ts           # leitura em streaming + filtro por município de residência
│   ├── file-cache.ts             # cache local em ./data (modo sem MongoDB)
│   └── sync.service.ts           # orquestra a sincronização
├── docs/                         # especificação OpenAPI e página do Swagger UI
├── scripts/sync.ts               # npm run sync / npm run povoar
├── container.ts                  # escolhe o armazenamento e monta as dependências
vercel.json                       # região das funções na Vercel (São Paulo)
├── serverless.ts                 # app sem sincronização (usado pela Vercel)
├── app.ts                        # aplicação Express
└── server.ts                     # modo servidor, com sincronização agendada
.github/workflows/sincronizar.yml # sincronização no GitHub Actions
```

Os testes ([tests/](tests/)) rodam as mesmas verificações na implementação em memória e no MongoDB, e conferem que as duas calculam exatamente as mesmas estatísticas para todas as combinações de filtros e agrupamentos.
