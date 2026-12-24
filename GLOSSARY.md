# DG Formação

Plataforma web gratuita de cursos e estudos da Igreja Batista Água Viva de Sorocaba (IBAV), com perfis por família e todo o conteúdo revisado antes de publicar. Este glossário fixa o vocabulário de issues, specs, ADRs e da interface. Quando o conceito tem um nome no código, ele aparece em _No código_. Termos que dependem de uma decisão pendente trazem o ID do DP (seção 12 dos requisitos).

## Linguagem

### Conta e acesso

**Conta**:
Registro do titular adulto: e-mail, senha, nome e telefone. Responde legalmente pelos perfis.
_No código_: `user` (tabela do Better Auth); as chaves que apontam para ela se chamam `user_id`.
_Evitar_: usuário, cadastro

**Titular**:
O adulto dono da conta. Sem qualificação, "titular" é sempre este; para o sentido da LGPD (a pessoa a quem os dados se referem), escreva "titular dos dados".
_Evitar_: dono da conta, pai, mãe, usuário

**Responsável**:
O titular agindo como responsável legal por um perfil infantil da conta, como na declaração do responsável e no acompanhamento pelo responsável.
_Evitar_: tutor, guardião

**Identidade de login**:
Forma de entrar numa conta: e-mail e senha no MVP, Google no pós-MVP.
_No código_: `account` (tabela do Better Auth). No código, _account_ é sempre isto, nunca a Conta.
_Evitar_: conta, credencial

**Sessão**:
Login ativo de uma conta num dispositivo. Uma conta pode ter várias.
_No código_: `session` (tabela do Better Auth).

**Papel**:
Atribuição de equipe guardada na conta: Instrutor ou Admin. Uma conta pode ter os dois.
_No código_: `role` do plugin `admin`, com os valores `instructor` e `admin`; uma conta sem papel de equipe tem o valor padrão `user`.

**Visitante**:
Quem navega sem sessão. Não é um papel guardado.

**Aluno**:
Quem estuda por um perfil. Não é um papel guardado: matrículas e progresso pertencem ao perfil, não à conta.
_Evitar_: estudante, usuário

**Instrutor**:
Papel de equipe que cria cursos, edita os cursos de que é editor e os envia para revisão.
_No código_: `instructor`.
_Evitar_: professor

**Admin**:
Papel de equipe que revisa, publica e arquiva cursos e gerencia a equipe, a taxonomia e as contas de alunos.
_No código_: `admin`.
_Evitar_: administrador, moderador

**Conta de equipe**:
Conta com ao menos um papel. Nasce só por convite e nunca tem perfil infantil.
_Evitar_: conta de staff, conta admin

**Permissão**:
Chave no formato `recurso:ação` (por exemplo, `course:publish`) concedida a um papel.
_No código_: `capability`, decidida pela função `can()`.
_Evitar_: capacidade, direito

**Convite**:
Criação de uma conta de equipe pelo admin, já com o papel definido.

**Liberação de acesso**:
Registro do admin que dá a uma conta acesso a um curso restrito. Chaveada pela conta, não pelo perfil: é acesso, não é do aluno (ADR-004).
_No código_: a permissão `course:grant`.
_Evitar_: liberação (sozinho, que também nomeia a liberação fragmentada de aulas), permissão, convite

**Suspensão**:
Ação do admin que impede uma conta de entrar e encerra as sessões dela.
_No código_: `ban` (plugin `admin`).
_Evitar_: banimento, bloqueio

**Bloqueio de login**:
Recusa temporária do login de uma conta depois de falhas de senha seguidas, por prazos crescentes (valores provisórios na spec A), com a resposta de uma senha errada e sem verificar a senha. Termina sozinho no fim do prazo. As falhas seguidas desde o último zero do contador formam uma sequência de falhas; o contador só zera com um login certo ou uma redefinição de senha, e é ele que decide o próximo bloqueio e o aviso ao titular. Diferente da Suspensão, que é do admin e encerra as sessões.
_No código_: `account_locked` (evento), `sign_in_locked` (motivo), `isSignInLocked`. O `account_locked` fica, sem migration.
_Evitar_: conta bloqueada, bloqueio (sozinho)

**Ação sensível**:
Ação de equipe que exige login recente: convidar ou suspender conta, mudar papel, aprovar ou arquivar curso, liberar ou revogar curso restrito.

**Aceite**:
Ato de aceitar os Termos de Uso e a Política de Privacidade, registrado com a versão e a data de cada documento e sem IP. Acontece no cadastro e, na conta de equipe, ao definir a senha do convite. Pendente: o texto e a base legal, DP-04.
_No código_: `consents`.

**Declaração de maioridade**:
Declaração do titular, no cadastro, de ter 18 anos ou mais. Registra a responsabilidade do titular, mas não verifica a idade. Não é a declaração do responsável, que é de outro momento (criar o primeiro perfil infantil). Pendente: DP-04.
_No código_: `consents`.

### Perfis

**Perfil**:
Identidade de uso dentro da conta. Guarda nome, avatar, tipo, matrículas e progresso.
_No código_: `profiles`.

**Perfil do titular**:
O perfil padrão criado junto com a conta, com o nome do cadastro. Toda conta tem um.
_No código_: `profiles.is_primary`.
_Evitar_: perfil principal

**Perfil padrão**:
Perfil que vê o catálogo sem a restrição de público-alvo.
_No código_: `kind = standard`.

**Perfil infantil**:
Perfil que o titular marca como infantil; só vê cursos de públicos-alvo permitidos para crianças. Pendente: o limite de idade (`child_profile_max_age`), DP-02.
_No código_: `kind = child`.

**Perfil ativo**:
Perfil escolhido em "Quem está assistindo?", guardado no servidor junto da sessão do dispositivo.
_No código_: `session_profiles`.

**PIN do titular**:
Código de 4 a 6 dígitos que o titular define e que é pedido ao sair de um perfil infantil para um perfil padrão.
_No código_: `account_pins`.
_Evitar_: senha do perfil

**Declaração do responsável**:
Aceite em que o titular declara ser responsável legal e autoriza o uso, registrado com texto e versão ao criar o primeiro perfil infantil. Pendente: forma do consentimento e verificação adicional, DP-05.
_No código_: `consents`.
_Evitar_: autorização parental

**Escopo do catálogo**:
Uma das duas variantes do catálogo, `standard` ou `child`, conforme o tipo do perfil ativo. Visitantes usam `standard`.

### Catálogo

**Catálogo**:
O conjunto dos cursos publicados, com busca, filtros e ordenação. O curso restrito só entra nele para a conta com liberação de acesso.

**Curso**:
Unidade publicável do catálogo, feita de módulos, aulas e materiais. Pendente: o nome na interface ("formação" como termo genérico), DP-07.
_No código_: `courses`.

**Curso restrito**:
Curso que só a conta com liberação de acesso vê; para as demais, inclusive o visitante, ele não existe. Não é público-alvo, que é faixa etária.
_No código_: `access_policy = by_grant`; os demais cursos têm `access_policy = free`.
_Evitar_: curso privado, curso oculto; confundir com o grupo de rotas `(restricted)`, que é o backoffice

**Formato**:
Classificação derivada do curso: só vídeo, só leitura ou misto. Pendente: os rótulos na interface (Curso, Estudo e Conteúdo Misto), DP-07.
_No código_: `content_format` (`video`, `reading`, `mixed`).

**Currículo**:
A estrutura de um curso: seus módulos e aulas, em ordem.
_Evitar_: grade, ementa

**Módulo**:
Agrupador ordenado de aulas dentro de um curso.
_No código_: `modules`.

**Aula**:
Unidade de conteúdo: vídeo ou leitura (PDF).
_No código_: `lessons`, com `type` `video` ou `reading`.

**Vídeo**:
Registro de um vídeo num provedor (YouTube no MVP), usado por aulas e trailers.
_No código_: `videos`, com `provider` e `external_id`.

**Trailer**:
Vídeo público de apresentação do curso.
_No código_: `courses.trailer_video_id`.

**Material complementar**:
Arquivo para download associado a uma aula ou ao curso. Não conta para o formato.
_No código_: `attachments`.
_Evitar_: anexo

**Arquivo de mídia**:
Arquivo guardado no storage (capa, foto, PDF, áudio), sempre referenciado por chave, nunca por URL.
_No código_: `media_objects`.

**Autor**:
Pessoa ou grupo exibido como responsável pelo curso (nome, bio, foto). Pode não ter conta.
_No código_: `authors`.

**Editor do curso**:
Conta de equipe ligada a um curso, que pode editá-lo: quem o criou e quem o admin ligar.
_No código_: `course_editors`.
_Evitar_: instrutor dono, dono do curso

**Categoria**:
Classificação temática de lista fechada, usada nos filtros do catálogo. Pendente: a lista oficial, DP-19.
_No código_: `categories`.
_Evitar_: assunto, tema

**Público-alvo**:
Faixa etária à qual o curso se destina; um curso pode ter vários. Pendente: as faixas de idade (DP-06) e quais públicos são permitidos para perfil infantil (`allowed_for_child`, DP-03).
_No código_: `audiences`.
_Evitar_: faixa etária, idade

**Nível**:
Grau de profundidade do curso: Iniciante, Intermediário, Avançado ou Todos os níveis.
_No código_: `courses.level`.

**Busca sem resultado**:
Termo buscado que não encontrou nenhum curso, contado por dia e sem vínculo com o perfil.
_No código_: `search_misses`.

**Tag / pílula**:
Marcador de conteúdo de vocabulário fechado. Futuro.
_No código_: `tags`.

**Trilha**:
Vitrine editorial da home ("Estudo Teológico", "Apoio para PGs" e outras). Não é categoria nem entidade do modelo no MVP. Pendente: DP-18.

### Fluxo editorial

**Backoffice**:
Área da equipe para criar, revisar e publicar cursos e gerenciar a equipe.
_Evitar_: painel admin, CMS

**Fluxo editorial**:
O caminho de um curso do rascunho à publicação, sempre com a revisão do admin.

**Estado do curso**:
Rascunho, Em revisão, Publicado ou Arquivado. Curso publicado não é editado: volta a rascunho para correção.
_No código_: `courses.status` (`draft`, `in_review`, `published`, `archived`).

**Envio para revisão**:
Ato do editor do curso que leva um rascunho completo ao estado Em revisão.

**Revisão**:
Registro de um envio e da decisão do admin: Aprovar (publica) ou Manter em rascunho. "Aprovação" é só a decisão de aprovar, não a revisão inteira.
_No código_: `course_reviews`.
_Evitar_: parecer, avaliação

**Pré-visualização**:
Visão somente leitura do curso, como o aluno o vê, sem criar matrícula nem progresso.
_Evitar_: preview

**Importação por planilha**:
Carga de cursos a partir da planilha `.xlsx` do modelo.
_Evitar_: upload em massa

### Aprendizagem

**Matrícula**:
Relação entre um perfil e um curso, com status, datas e a última aula acessada.
_No código_: `enrollments`.
_Evitar_: inscrição

**Progresso**:
Conjunto das aulas concluídas por um perfil. O percentual é derivado.
_No código_: `lesson_progress`.

**Salvos**:
Lista de cursos guardados por um perfil para ver depois, independente da matrícula. Pós-MVP.
_No código_: `saved_courses`.
_Evitar_: favoritos

### Registros e operação

**Registro de auditoria**:
Registro de cada ação de equipe no backoffice: quem, o quê, quando, antes e depois.
_No código_: `audit_log`.
_Evitar_: log, histórico

**Registro de segurança**:
Registro de eventos de autenticação, bloqueios de login, recusas por rate limit e recusas de autorização, com IP, para investigar incidentes e ataques. É o único registro que guarda o IP; fora dele, o IP só aparece na chave dos contadores de limite.
_No código_: `security_events`.
_Evitar_: log, log de acesso

**Registro de execuções**:
Registro de cada execução do job diário: o job, o início, o fim, a situação (sucesso ou falha) e os detalhes, com quantas linhas cada limpeza apagou, o tamanho do banco e os passos que falharam. Só o job diário grava, uma linha por execução, no fim dela; o papel só de leitura lê, para o relatório de capacidade. Não tem dado pessoal.
_No código_: `job_runs`, com o enum `job_run_status`; `recordJobRun`, `measureDatabaseSize` e `databaseSizeBytes`.
_Evitar_: log de jobs, histórico

**Teto diário**:
Número máximo de linhas novas que o registro de segurança ganha num dia UTC, configurável de 1 a 2.000, com padrão 1.000. Acima dele, o evento que criaria uma linha nova conta numa linha de transbordo, e o primeiro do dia avisa a equipe. Os eventos que exigem credencial válida ou sessão ficam fora dele. É aproximado: eventos simultâneos na borda podem passar dele por poucas linhas.
_No código_: `SECURITY_EVENTS_DAILY_CAP`.
_Evitar_: limite, cota

**Orçamento diário de avisos**:
Número máximo de avisos de bloqueio de login enviados por e-mail num dia UTC, por ambiente, configurável de 1 a 100, com padrão 30 em produção e 10 nos outros ambientes. Acima dele o aviso não sai, nem fica para depois, e a primeira recusa do dia avisa a equipe.
_No código_: `SIGN_IN_LOCK_WARNINGS_DAILY_BUDGET`.
_Evitar_: limite, cota

**Marca diária**:
Registro no banco de que um aviso à equipe já saiu num dia UTC. Garante que cada tipo de aviso saia no máximo uma vez por dia, por mais vezes que a causa se repita e por mais instâncias que o app tenha. Usada no orçamento diário de avisos e nas falhas de envio de e-mail.
_No código_: `warnOnceInDay`, sobre a tabela `daily_counts`.
_Evitar_: flag, trava

**Linha de transbordo**:
Linha do registro de segurança que só conta os eventos que criariam uma linha nova acima do teto diário: uma por evento e hora, sem IP, user agent nem detalhes. A falha de login e o pedido de redefinição contra conta de equipe têm a sua, com a conta.
_No código_: `overflowRow`, com a chave começando por `overflow:`.
_Evitar_: excedente, linha de overflow

**Log da aplicação**:
Registros que a aplicação escreve sobre o que aconteceu no servidor, cada um uma linha em JSON com o nível, o nome do evento, o trace, a release e o ambiente, e só com chaves de uma lista fechada de no máximo 50. Uma falha entra só pelo nome e pelo código do erro, nunca pela mensagem. Nenhum registro leva e-mail, telefone, nome, senha, token, corpo de requisição nem IP. Vai ao console e, quando o export está configurado, ao Axiom por OTLP, com os traces num dataset à parte.
_No código_: `logger`, `logKeys`, `LogFields`, `LoggableError` (feito só por `loggable()`), `startTelemetryExport`.
_Evitar_: log (sozinho, que também nomeia os registros de auditoria e de segurança)

**Erro inesperado**:
Falha não prevista numa rota, página ou ação, no servidor ou no navegador, que vai ao Sentry com a release e o ambiente, sem dado pessoal: no servidor, a falha entra só pelo nome, pelo código do erro e pela pilha; no navegador, a mensagem vai sem e-mails nem IPs. Também vai ao log da aplicação quando a aplicação a captura.
_No código_: `telemetry.error`, `reportRequestError`, `reportUnexpectedError` (no servidor e no navegador), `startErrorReporting`, `startBrowserErrorReporting`; no job diário, um evento por passo (`daily-job-<passo>-failed`), mais `daily-job-heartbeat-failed` e `daily-job-failed`.
_Evitar_: exceção (sozinho), bug

**Resultado esperado**:
Resposta prevista a uma requisição que termina em 4xx: falha de validação, rate limit, login com falha, recusa 403 ou 404 e `reauth`. Não é erro inesperado e não gera evento no Sentry.
_No código_: "expected result" (nos nomes dos testes); não chama `telemetry.error`.
_Evitar_: erro (para estes casos)

**Release**:
A versão do código em execução, que todo registro do log da aplicação e todo trace nomeiam: o commit do deploy em staging e produção, onde é obrigatória, e "unversioned" em local e ci.
_No código_: `appRelease`, a partir de `VERCEL_GIT_COMMIT_SHA`.
_Evitar_: versão, build

**Cota gratuita**:
Limite de uso de um plano gratuito de provedor: por dia, por mês, por ciclo de cobrança, nos últimos 30 dias ou como contagem fixa, sem janela.
_No código_: `limit`, `unit` e `window` de cada métrica do inventário de cotas.

**Gatilho de upgrade**:
Nível de uso de uma cota que dispara a troca de plano ou de provedor.
_No código_: `warningPercent` (70), `criticalPercent` (90) e `upgrade` de cada métrica do inventário de cotas.

**Inventário de cotas**:
Lista versionada de métricas, em que cada métrica é uma Cota gratuita, com o limite, a unidade, a janela, o nível de aviso (70%) e o crítico (90%), como é medida e o upgrade. A janela de um dia é o dia UTC. Trocar de plano é mudar essa lista.
_No código_: `ops/capacity.json`, na lista `metrics`, com `measurement` para como se mede, `scope` nas cotas somadas na organização e `used` nas contagens fixas.

**Job diário**:
Tarefa agendada uma vez por dia na hospedagem, que faz as limpezas e mede o tamanho do banco, cada passo mesmo que um anterior tenha falhado, registra a execução no registro de execuções e, só com todos os passos certos, pinga o heartbeat.
_No código_: `runDailyJob` (em `src/jobs`), chamada pela rota `GET /api/jobs/daily`; `DailyJobCounts`, as contagens que ela devolve; `DailyJobStep`, os passos; `failedSteps`, os que falharam.

**Heartbeat**:
Monitor do Better Stack que espera um ping de um job dentro do período e da carência, e alerta quando ele não chega. O ping sai só quando a execução deu certo; uma falha só deixa de pingar. A URL do heartbeat é segredo e só existe na produção.
_No código_: `Heartbeat`, `httpHeartbeat`, `dailyJobHeartbeat`, `HeartbeatPingError`, `DAILY_JOB_HEARTBEAT_URL`.
_Evitar_: ping (sozinho)

**Health check**:
Rota pública, sem sessão, que diz se a plataforma responde: faz uma consulta ao banco e devolve o ambiente e a release, ou 503 sem detalhe.
_No código_: `GET /api/health`, `checkDatabase`.

**Relatório de capacidade**:
Relatório diário, rodado no GitHub Actions, que mede o uso de cada cota gratuita e abre issues quando ela se aproxima do teto.

### Site

**Contato do site**:
O canal único pelo qual o site diz como falar com a equipe: um e-mail, ou um endereço `https:` (WhatsApp ou formulário externo). Qualquer outro esquema é recusado quando o valor é lido, e um endereço de outro site abre na mesma aba e diz que leva a outro site. Alimenta o "Fale Conosco" do rodapé, e a página do curso (spec D) usa o mesmo.
_No código_: `siteConfiguration.contact`, lido por `siteContactLink`.
_Evitar_: contato (sozinho), canal de atendimento

### Pendentes

**Membro**:
Rótulo do protótipo ("Membro & Aluno IBAV", "Área de Membros") sem conceito definido. Não existe no MVP. Pendente: DP-17.

**Encarregado**:
Pessoa designada para tratar dos dados pessoais (DPO) e atender os titulares dos dados. Pendente: a designação, DP-10.
_Evitar_: DPO (só entre parênteses)
