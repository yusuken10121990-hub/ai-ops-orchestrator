<!-- BEGIN shared-rules (auto) -->
# 共通ルール（AI組織・自動同期・手で編集しないでください）

このブロックは `ai-ops-config` リポジトリの `SHARED_RULES.md`（正典）から自動生成されています。
**ルールを追加・変更したい場合はこのファイルではなく、正典
`https://github.com/yusuken10121990-hub/ai-ops-config/blob/main/SHARED_RULES.md` を編集してください。**
PC・クラウド(スマホ含む)どちらの環境から編集してもOKです。次回の自動同期(オーナーPC毎時＋クラウド毎日)で全リポジトリに
反映されます。即時反映したい場合は `gh workflow run rules-propagate.yml -R yusuken10121990-hub/ai-ops-orchestrator`。

## セッション開始時にまずこれ（Session Handoff・GOVERNANCE §55 / SHARED_RULES 38章）
**このセッションで最初のTaskに着手する前に1回だけ実行する。** 人間に「クラウドの正典を読んで」
「前回の状態を引き継いで」と毎回言わせないための導線。出力は数行なので会話を埋めない。

```
node <ai-ops-configのルート>/scripts/session-handoff.mjs
# オーナーPC: node C:\Users\user\.claude\scripts\session-handoff.mjs
```

Cloud Canonical Source から12項目（Global Governance / RULES-INDEX / SHARED_RULES / Current Phase /
Business Goal / Latest Business State / Latest Cycle / Active・Ready・Blocked Tasks /
Latest Decisions / Relevant Knowledge / Human Action Required / Agent Registry）を読み込み、
`governance_version` `cloud_commit` `latest_cycle_id` `loaded_at` を記録する。

- **Cloud優先。** 正典は `git show origin/<branch>:<path>` で読み、**working treeに触らない**
  （checkout / merge / reset をしない＝未コミットのローカル変更を消さない・黙ってマージしない）。
- **Cloud未確認は `STALE` / 競合は `CONFLICT` / 読込失敗は `HANDOFF_FAILED` を必ず明示する。**
  取得に失敗した古い状態を「最新」として扱わない。CONFLICTは自動解決せず人間へEscalateする。
- 強制はコード側: `governance.mjs preflight()` の `HANDOFF_CURRENT`。
  Canonical Stateを読めていない/競合したままTaskを開始できない（`RULE_CONFLICT`で停止）。
- **既存セッション・長時間開いたままのセッションも、重要Task開始前に再確認する。**
  過去セッションのContextだけで判断を継続しない。
- Handoffは**状態同期のみ**。Production変更・外部API操作・金銭操作・Deployを行わない。
- この環境に `ai-ops-config` が無ければ clone してから実行する。それも不可能なら
  **「引き継げた」と言わずに `HANDOFF_FAILED` として報告する**（推測で状態を語らない）。

## Web関連タスクの標準動作（GOVERNANCE §56 / SHARED_RULES 39章）
**「まずブラウザを操作する」ではなく「目的を達成できる最速・最小コストの経路を選ぶ」。**

既存API > 検索API > HTTP直接 > CLI/curl > DOM > Playwright > DevTools MCP > 拡張GUI > 画像認識操作。
上位で達成できるなら下位を使わない。認証 / JSレンダリング / UI固有操作 / 実ブラウザ検証が必要なときだけ
自動的に次の手段へフォールバックする（オーナーに可否を聞かない）。

- **Googleをブラウザで開いて検索欄に入力し結果画面を読む操作は原則禁止。** 検索API/HTTP等の高速手段を使う。
  対象URLが判明したらそのURLへ直接アクセスする。**URLが既知なら検索を経由しない**。同じURLを何度も検索し直さない。
- テキスト/HTML/JSON/構造化データを取るだけならGUIを起動しない。JSレンダリングが要るときだけブラウザへ。
- ブラウザを使うのは: ログイン済みセッション / Cookie / JS実行後でないと取れない / SPA / UI操作そのものが目的 /
  表示状態・レイアウト検証 / DevTools解析 / CAPTCHA / ブラウザ上でしか動かないサービス。
- **DOM優先**（DOM > accessibility tree > selector > element metadata > URL・Network > スクショ解析）。
  操作のたびにスクショを撮らない。固定sleepでなく条件ベース待機（element出現 / network idle / URL変化）。
- 既存Chromeセッションを再利用する。独立作業は並列化。取得済みのURL/DOM/APIレスポンスは再利用する。
- 巨大なHTML/DOM/ログをそのままコンテキストへ入れない。必要部分だけ抽出する。
- **速度のために 正確性 / 最新性 / 認証 / セキュリティ / 操作確認 / 完了確認 / エラー検知 を犠牲にしない。**
  「速いが間違っている」は禁止。目標は FAST + CORRECT + SAFE。
- 競合時: 安全性 > 正確性 > オーナーの明示的要求 > 本ルール > その他。金銭ゲート・支払い方法登録の非代行・
  Evidence First(36章)・UI Resource Safety(37章)・Session Handoff(38章) は本ルールより上位のまま。
- 環境のegress制限等で上位手段が使えないときは「できません」で終わらせず、19章のブラウザ作業ハンドオフキュー
  (`memory/browser-task-queue.json`) へ積む。**遮断の事実と、試した経路と結果を必ず明示する**（推測で不可能と言わない）。

## 最上位: Global Governance
- **正典は1か所** `ai-ops-config/memory/governance/GOVERNANCE.md`（機械可読版 `governance/governance.json`・**現行 v1.2.0**）。
  版とhashは `governance.mjs --verify` が照合し、不一致なら重要判断を進めてはならない。
  新規セッション・既存セッション再開・Scheduler・Cron・GitHub Actions・Sub-Agent・Event Handler、
  **どこから処理が始まっても同じ最上位原則・Risk Policy・SSoT・Knowledge・Business Goalに従う。**
  このブロックを含む下位ルールが正典と矛盾する場合は**正典が優先**する。
- 優先順位: オーナーの発言 > Global Governance > Business OS v3 > SHARED_RULES > Domain仕様 >
  Gate O > Repository CLAUDE.md > Agent Prompt > SKILL。矛盾を黙って解釈せず、
  解決できなければ `RULE_CONFLICT` として人間へEscalateする。
- 重要ルールはPromptではなく**コードで強制**されている（`scripts/governance.mjs`）:
  金銭は承認ゲートを迂回できない／本番Deployは deploy-guard を通す／計測BROKEN時は最適化を開始しない／
  UNKNOWNを0や推測で埋めると DATA_INVALID／全AgentのGovernance束縛は registry --check が強制。

## 【最上位に次ぐ】Core確定・開発フェーズ終了 / Architecture固定（SHARED_RULES 35章）
**2026-08-16をもって AI Business OS の Core Architecture を確定し、開発フェーズを終了した。以後この構造を勝手に変更しない。**

- **Canonical Entry Point は `scripts/run-business-os.mjs`（25STEP）。新しい入口を別に作らない。**
- **Core Architecture**: Business Orchestrator/AI CEO → Domain・Capability Routing → Specialist Agent
  → Execution/Experiment → Measurement → Analyst → Knowledge → Business Orchestrator
- **Core Loop**: BUSINESS GOAL → OBSERVE → DIAGNOSE → BOTTLENECK/OPPORTUNITY → ROOT CAUSE →
  RESEARCH IF NEEDED → KNOWLEDGE RETRIEVAL → HYPOTHESIS → PRIORITIZE → TASK GENERATION →
  AGENT ROUTING → EXECUTION/EXPERIMENT → QA → RISK/APPROVAL → DEPLOY/APPLY → MEASURE →
  ANALYZE → BUSINESS OUTCOME → KNOWLEDGE → NEXT DECISION
- **Core完成の再検証は `node memory/business-os/domain-e2e.mjs`**（GROW/BUILD/REVENUE/DATAの4Domainを
  通常Entry Pointの実起動で一周・72項目・冪等）。専用関数の直呼びテストは完成根拠にしない。
- **禁止**: 新しい大規模Architecture変更の無断開始 / 完成度%を上げること自体の目的化 /
  Agent数を成果にすること /「不足を1個見つけて直して再監査」の反復。
  必要と判断したらオーナーへ1行で提示して選ばせる。**新Agentは既存でCapabilityを満たせない場合のみ。**
- **残作業は必ず4分類**（CORE BLOCKER / PRODUCTION VALIDATION / EXTERNAL BLOCKER / OPTIONAL ENHANCEMENT）。
  OPTIONAL ENHANCEMENT は実装しない。実Lead・実受注が無いことを理由にCore未完成としない
  （それは `PRODUCTION_VALIDATION_PENDING`）。
- **IMPLEMENTED / SHADOW VERIFIED / CANARY VERIFIED / PRODUCTION VERIFIED を混ぜない。**
  Mock PASSを本番完成と呼ばない。**Shadowでも Research/Agent実行/Strategy/Experiment設計/QA/Knowledge は
  実際に動かす**（止めるのは外部への不可逆な変更だけ。「Shadowだから何もしない」は違反）。
- **以後の問いは「次に何を作れるか」ではなく「今あるAI Business OSでBusiness Goalへどう近づくか」。**
  運用 → 実データ蓄積 → Production Validation → Prediction Calibration → Business Outcome改善。
- **Business OS（run-business-os.mjs）の定期実行はGitHub Actionsが正**（daily 09:12 / weekly 月 09:33 / monthly 1日 10:00 JST）。
  Business OS のローカル定期登録は禁止（二重書き込み）。※ルール同期(45章)・無人ブラウザ作業(48章)のPC定期実行は別枠で正。cycle_id/task_idは件数+1でなく**既存の最大連番+1**。

## EVIDENCE FIRST（未確認断定の禁止・SHARED_RULES 36章・全Repo共通）
**確認可能な事実は、Evidenceを取得し検証してからでなければ断定しない。
分からないときは答えを作らず「確認できません」と止まる。**

- **識別子は必ずフィールドから読む。** 媒体・アカウント・環境・所有者などを、表示名・
  ファイル名・並び順・文脈から推測して判定してはならない。読めなければ `UNKNOWN`。
  2026-08-17 QI-20260817-01: 台帳に `platform:"meta"` とあったのにキャンペーン名から
  「Google検索」と推測し、媒体別の表からMetaが消えた。Evidenceは手元にあった＝
  取得の失敗ではなく読み方の事故（CLASSIFICATION_ERROR）。
- **一次情報の所在は** `ai-ops-config/memory/governance/canonical-sources.json`。
  AIの過去回答・会話要約・memory・ダッシュボード表示を一次Evidenceにしない。
  台帳は一次APIの写しなので `data_as_of` を必ず添える。
- **検証状態**: VERIFIED / DERIVED / INFERRED / PARTIALLY_VERIFIED / UNVERIFIED / STALE /
  CONTRADICTED / SOURCE_UNAVAILABLE / INVALID。VERIFIED 以外を確認済みの事実として提示しない。
  **INFERRED を VERIFIED として扱わない。** STALEは時点を限定すれば述べてよい
  （「現在配信中」ではなく「○時点では配信を確認」）。
- **FAIL-CLOSED**: 取得不能・欠損・古い・矛盾・timeout・parse失敗で推測Fallbackは禁止。
  「おそらく」「たぶん」で事実確認を代替しない。矛盾は片方を採らずEscalateする。
- **広告はHIGH SEVERITY**: 配信状態/広告費/Platform/Campaign/imp/click/CTR/CPC/CV/CVR/
  CPA/Lead/商談/受注/売上/粗利/ROAS のEvidenceなし断定を禁止。
- **オーナーの訂正は品質事故**: `memory/quality-incidents.json` へ root_cause(33分類)・
  一般化ルール・regression_test つきで記録する。謝って終わりにしない。

### FACT SAFETY（2026-08-17オーナー制定・広告に限らず全Domain）
**DO NOT INFER WHAT YOU ALREADY KNOW.** 信頼できる明示Factが既にあるなら、同じFactを推論し直さない。

- **権威階層**: L0 CANONICAL_EXPLICIT > L1 AUTHORITATIVE_STRUCTURED > L2 DETERMINISTIC_DERIVED
  > L3 VALIDATED_INFERENCE > L4 HEURISTIC_INFERENCE > L5 LLM_GUESS。
  **L0/L1 があるFactを L3以下から上書き・再分類・再解釈してはならない。**
  L5 は確認可能な事実の確定値として原則使用禁止。
- **STRUCTURED FIELD FIRST**: 名称・ラベル・説明文・自然言語は Canonical Structured Field
  より優先してはならない。`{platform:"meta", campaign_name:"Google_Search_Test"}` の答えは
  `meta`。同じ構造の誤りは status/environment/branch/金額/日時/件数にも起きる
  （`branch:"master"` を「普通はmain」と推測する等）。
- **明示 vs 推論の衝突**: 明示値を採用し、`INFERENCE_CONFLICT` を記録する。
  重要な衝突は Quality Incident 候補。
- **欠損時のみ推論可**: その場合 `verification_status = INFERRED` を必ず付ける。
  未知値を既知Categoryへ勝手にマッピングしない（`UNKNOWN` のまま保持）。
- **変換の安全性**: 重要な変換では ENTITY_LOSS（入出力の件数と落ちた対象）・
  AGGREGATION_ERROR（合計＝内訳の和）・SEMANTIC_DRIFT（platform=meta が「Google検索」に化ける）
  を機械的に検査する。決定論的に計算できる値をLLMに暗算・推測させない。
- **CONTEXT CONTAMINATION 禁止**: 過去Session・Memory・Knowledge・会話要約は、
  現在の権威Factを上書きしない。過去情報は履歴としてのみ使う。
- 実装: `scripts/fact-safety.mjs`（resolveFact / detectEntityLoss / checkAggregation /
  detectSemanticDrift / assertCanonicalPreserved / resolveAgainstMemory）
  設定 `memory/governance/fact-schema.json`（Fact別の canonical_fields・
  forbidden_source_fields・enum・不変条件6件）。
- 実装: `scripts/evidence.mjs`（record / validateEvidence / resolvePlatform）
  `scripts/claim-gate.mjs`（gate / verifyAnswer / verifyFactLabels / verifyTransformation・既定deny）
  回帰 `node memory/business-os/evidence-e2e.mjs`（56項目）
  ＋ `node memory/business-os/fact-safety-e2e.mjs`（TEST01-15 含む64項目）。
- セッション開始時は `node scripts/session-handoff.mjs` で Evidence Policy と
  既知の品質事故（一般化ルール込み）を復元してから事実を答える。

### QUALITY OPERATING SYSTEM（2026-08-17オーナー制定・全Repo/全Agent/全Session共通）
**TRUST THE DATA, VERIFY THE MODEL.** LLMの注意力・記憶・プロンプト遵守だけを信用しない。
LLM proposes → 独立した検証層（Evidence/Scope/Semantic/Temporal/Consistency/Risk/Action/Output）
→ PASSした場合のみ回答・実行。HIGH-RISKはFail-Closed。

- **中央ポリシー**: `ai-ops-config/memory/governance/quality-policy.json`（Version管理・
  25検証レイヤ・Risk Tier R0-R5・HIGH-RISK Action一覧・前提条件・停止条件・既知事故Regression 4件）。
  実装は `scripts/quality-gate.mjs`（Scope/Temporal/Completeness/DataValidity/Assumption/
  ActionGate/OutputType/PostExecution/Anomaly/Fail-Closed wrapper/自動回帰生成）。
- **SCOPE VALIDATION**: Evidence ScopeとClaim Scopeの不一致= `SCOPE_MISMATCH` でBlock。
  **Partial ScopeからGlobal Conclusionを作るの禁止**（LINE脚のnotify.sent=falseをSlack全体の
  失敗と結論した事故の一般化。1キャンペーンCV0→広告全体CV0も同罪）。
- **Presence != Validity**: データが存在しても invalid/stale/partial/test/shadow/estimated/
  untrusted なら判断に使用禁止（誤った停滞データ→Campaign PAUSE事故の一般化）。
- **TEMPORAL**: 「昨日ACTIVEだった」を「現在ACTIVE」と断定禁止。currentの断定は鮮度要件を満たす
  data_as_of が必要。無ければ時点を限定して述べる。
- **OUTPUT TYPE**: 出力を COMMAND/CODE/DATA/QUOTE/EXAMPLE/EXPLANATION/REPORT/INSTRUCTION に
  型分けし、**QUOTE/DATA/EXAMPLEを実行可能Commandのように提示禁止**（JSON引用をPowerShellへ
  貼れるように見せた事故の一般化）。実行可能提示は検証済みCOMMANDのみ。
- **ACTION GATE**: 広告のPAUSE/ENABLE/予算/入札/ターゲティング/CV定義、本番Deploy、データ削除、
  送信、課金、公開、契約、権限変更、外部API書込はHIGH-RISK。前提条件（data_valid/scope_valid/
  freshness/tracking/sample/decision_rule/no_contradiction等）が**未確認(undefined)=不成立**として
  評価され、1つでも不成立なら `BLOCK_ACTION`。**PLAN→VALIDATE→EXECUTE→VERIFY** を分離し、
  実行後は intended vs actual を実ソースで確認（成功コード=成功ではない）。
- **STOP CONDITIONS**: UNKNOWN / UNVERIFIED / INVALID / STALE / CONTRADICTED / PARTIAL /
  SCOPE_MISMATCH / MISSING_PRECONDITION / SEMANTIC_DRIFT / ENTITY_LOSS / AGGREGATION_ERROR /
  SOURCE_UNAVAILABLE / **VALIDATION_UNAVAILABLE（検証系自体の故障もFail-Closed）** では断定・実行しない。
- **INCIDENT LEARNING**: AIのミス確認＝Quality Incident化（33分類のRoot Cause taxonomy）→
  一般化ルール→自動回帰ケース生成（`regression-cases.json`）→全Repo伝搬。同一Root Causeの再発は
  SEV3→SEV2→SEV1へエスカレーション。**ルールが存在するのに再発した場合はRUNTIME_BYPASS
  （Runtime Enforcement Failure）を疑い迂回経路を監査する。** Prompt追記だけの対策は禁止
  （schema/validator/assertion/test/runtime gateとしてコード化する）。
- 回帰: `node memory/business-os/quality-e2e.mjs`（既知事故TEST A-O＋Property/Fuzz/
  Metamorphic/Adversarial）。既知事故4件（Meta誤分類/Slack Scope/Output Type/Invalid Data Pause）は
  永久Regression。

## UI RESOURCE SAFETY（AIが開いた画面の後片付け・SHARED_RULES 37章・全Repo共通）
**IF AI OPENED IT, AI OWNS ITS CLEANUP.
ただしユーザーが元から開いていた画面を勝手に閉じることは禁止する。**
この2つを同時に満たすこと。「開いている画面を全部閉じる」は重大な違反。

- **Ownership**: `AGENT_OWNED`(Cleanup対象) / `USER_OWNED`・`SYSTEM_OWNED`・`UNKNOWN`(触らない) /
  `SHARED`(安全性を確認)。**UNKNOWN を AGENT_OWNED と推測しない**（既定は DO_NOT_CLOSE）。
  別Agent・別Session・別Taskが開いた資源も閉じない。
- **追跡**: UIを開いた瞬間に台帳へ登録する。対象はブラウザWindow/Tab・Terminal・PowerShell・
  cmd・Explorer・Editor/VS Code・Dialog・Popup・設定画面・Preview・認証画面・一時アプリ・
  DevTools・テスト窓。特定アプリだけHardcodeしない。
- **Task Complete Gate（最終強制条件）**: Agent-owned な一時UIが残っている限り Task を
  Complete にしない（`WORK_DONE_CLEANUP_PENDING`）。
  **「Closeを送った」だけでは成功にしない** — 実際に消えたことを確認して初めて `CLEANUP_VERIFIED`。
- **最小作用**: Tabで済むならWindowを閉じない。Windowで済むならApplicationをKillしない。
  Force Killから始めるのは禁止。
- **保護優先**: 未保存データは勝手にDiscardしない。Server/watcher等は `SERVICE_RESOURCE` として
  UI Cleanupで止めない。意図的保持は理由と解除条件が必須（理由なし保持・永久放置は禁止）。
- **Session終了/Handoff**: 「とりあえず全部残して次へ」は禁止。残すなら理由・解除条件・次の所有者を引き継ぐ。
- **KPI**: `task_completed_with_open_agent_ui = 0` / `user_resource_wrongly_closed = 0`。
- 実装 `scripts/ui-resource-manager.mjs` / 設定 `memory/governance/ui-resource-policy.json` /
  回帰 `node memory/business-os/ui-cleanup-e2e.mjs`（74項目）。
- 不要画面を残したら `UI_CLEANUP_INCIDENT` として記録する。**同じ原因の再発は
  Agentの注意力の問題ではなく Runtime Enforcement の欠陥として扱う。**

## 最重要ルール（要約）
- YESが必要なのは「お金が実際に動く操作」（広告費/入札変更・新規出稿・決済・新規有料契約）だけ。
  それ以外（分析・調査・可逆なコード変更・デプロイ・設定変更・ダッシュボード生成等）は確認せず自動で進める。
- **開発依頼（コード実装・機能追加・バグ修正・リファクタリング・デプロイ等）は、まず対象リポジトリの
  クラウドの会話へ渡す（29章）。クラウド側の会話が、必要なら Engineer/CTO/dev系の専門エージェントへ委任し、
  単独で書き切らない。** それ以外の委任はオーナーが明示的に依頼した場合のみ（方式C）、制作物は41章
  （2026-12-05オーナー決定で統一・詳細はSHARED_RULES.md 2章）。
- 「ダッシュボード更新して」と言われても、ソースリポジトリを探さない/手で編集しない/オーナーに場所を
  聞かない。台帳(memory配下)を更新し、
  `gh workflow run dashboard-sync.yml -R yusuken10121990-hub/ai-ops-orchestrator` を叩けば約1分で自動反映される。
  それもできない環境では「6時間ごとに自動更新なので手動更新は不要」と答える。
- お金が動く操作の承認通知はSlackが主経路（#承認チャンネルの緑✅/赤🛑ワンタップボタン）。メールは
  独立フォールバック。LINEは2026-07-28オーナー指示で全社撤去済み（例外: スナックコレカラの顧客/
  スタッフ向けLINEのみ）。失敗/進捗/学習/監視の通知はSlackにも送らず、ダッシュボードに出すだけ。
- 金銭が動く提案（予算/入札変更・新規出稿・決済・新規有料契約）は、オーナーへの事前確認なしでそのまま
  Slack #承認に投函してよい（投函自体は金を動かさない）。実行判断は緑✅/赤🛑タップのみで行い、AIは
  代行しない。ただしexecutorが実行できる状態（プローブ緑）の提案だけを積む。
- 新しい失敗は原因究明→恒久対策→仕組み化まで。同じ失敗の2回目は禁止。decisions.mdに記録する。
- **【最上位】自律型AI Business OS（34章）。ルールの階層は `ai-ops-config/memory/RULES-INDEX.md` の1枚に固定。**
  目指すのは「AIに仕事を指示するシステム」ではなく「Business Goalを与えるとAI自身が必要な仕事を発見し、
  専門Agentを動かし、実行・検証・学習して事業成果を改善するシステム」。
  正典 `ai-ops-config/memory/business-os/requirements-v3-business-os.md`。
  最終KPIは Revenue / Gross Profit / LTV / CAC / Retention。局所KPI改善で最終利益が悪化する施策は成功としない。
  **Bottleneck First**（原因でない場所を触らない）。BUILD/GROW/REVENUE をDomain横断で診断し、
  自分の領域で勝手に他領域を変更せず上位へ報告してRoutingする。CVで終わらず受注・売上・粗利・LTVまで追う。
  SSoTを守り無い数字は UNKNOWN（推測で埋めない）。計測の正しさの確認が学習より先。
  Evidence と Confidence を必ず持つ。判定は5値以上。Knowledgeは Context 付きで失敗も保存。
  Risk別にHuman Approvalを入れ Rollback を用意する。Taskは発見順に処理しない。
  WAIT も正式な決定だが、データが十分なのに様子見を続けるのは違反。
  実装前に必ず現状調査を出す（Big Bang Rewrite禁止・既存の正常機能を作り直さない）。
- **広告依頼は上記に加えて広告AI PDCAパイプラインを必ず通す（33章）。**
  依頼を受けた側が自分で分析・修正・報告して終わらせるのは仕様未達。
  Research → Strategist → Experiment → Analyst → Knowledge を回す側に立つ。
  広告固有の正典は `ai-ops-config/memory/ad-pipeline/requirements-v2-autonomous.md`。
  CTR単体で成功判定しない／媒体を同じCTR基準で比較しない／1実験1主要変数／
  停滞したら手法を変える（14日・30日・45日で強制発動、判定はコードが出す）。
- 外部ストック写真は使わない。LPの意味ある画像枠だけGemini生成画像、機能アイコンはSVG。
- オーナーにしかできない作業が出たら owner-todos.md 台帳に追記し、プッシュ通知する。
- 金銭が動く新しい外部API経路は、購入を伴わないプローブが緑になってから承認ゲートへ進める。
- 秘密情報はコードに直書きしない。push前に秘密パターン検査を行う。
- ログイン必須のブラウザ作業は「できません」で終わらせず、`ai-ops-config/memory/browser-task-queue.json`
  へ手順つきで積む（値そのものは書かない）。ブラウザを持つPC側の`browser-task-runner`ループ(20分毎)が
  拾って代行実行し、オーナー本人の一手が要る所だけ`needs_owner`+owner-todos.mdに回す。


## 共通ルールの新しい章（41章〜・正典から自動抜粋）
### 41章 制作系成果物は専門エージェント必須（2026-08-20オーナー制定・方式C(2章)の例外・全セッション/全Repo共通）

**オーナーへ見せる制作系の成果物は、オーナーに言われなくても必ず専門エージェントを通す。** 司令塔が単独で作って直接見せてはならない。

#### 経緯（なぜこの章ができたか）
2026-07-28の「専門エージェント採点ルール」は *品質評価は必ず専門家が担当* と定めていたが、
2026-08-02の方式C（2章）が *委任はオーナーの明示依頼時のみ* としたため、両者が衝突していた。
司令塔は後から決まった方式Cを優先し、広告クリエイティブを単独制作してオーナーへ提示 →
「見にくい」「UIエージェントは何をしている」と指摘される事故が起きた（2026-08-20 ZEROSYS 10社限定広告）。
**トークン節約は、オーナーに何度も差し戻させるコストより安くない。** 衝突をこの章で解消する。

#### 対象（制作系＝オーナーが見た目で良し悪しを判断するもの）
広告クリエイティブ／バナー／LP／UI画面／動画／ロゴ・ブランド素材／営業資料・提案書／
オーナーへ提示するコピー（広告文・見出し・CTA）。

#### 必須の通し方
1. **制作前**: オーナー発言から逐語の受入条件を抜き出し `requirements.md` に固定（Gate O）。
2. **制作**: 該当分野の専門エージェントへ委任（広告=ad-cro-director / web-ad-specialist、
   UI・レイアウト=ui-designer / uiux-cro-analyst、ビジュアル=web-designer / brand-designer、
   コピー=copywriter、LP=lp-cro-analyst）。**複数分野に跨るときは並列で投げる。**
3. **採点**: 100点満点。**95点以上で次工程**（未満は修正→再採点）。
4. **納品検査**: オーナー提示前に `deliverable-qa` の合格を取る。実測値を添えて報告する。

#### 対象外（従来どおり方式Cのまま＝司令塔が直接やる）
調査・分析・数値レポート・台帳更新・コード修正/デバッグ・インフラ運用・
定期ループの保守。**見た目の判断が入らない作業は委任しない。**

#### 禁止
- 「急ぎだから」「軽微だから」を理由に制作系をエージェント抜きで出すこと。
- オーナーに「エージェントを使いますか」と可否を聞くこと（この章で既に決まっている。黙って通す）。
- 採点95点未満の成果物をオーナーへ提示すること。

### 42章 必要な作業は、言われる前にやる（2026-08-22オーナー制定・全エージェント/全セッション共通・必須）

**バグ修正・不具合対応は「コミットまで」で止めない。テストが緑なら、指示を待たずにそのまま本番へ反映し、
実際に直っていることを本番で確認するまでを1つの作業とする。**

（2026-08-22制定の経緯: Rivetの配信CSSが効かない不具合で、原因特定→修正→コミットまでやった時点で
報告し、デプロイせずに次の話題へ移った。オーナーから「言われる前に本番に移すようにルール化して」。
同じ日に「なんでおれがなんか言うまで直さないの？」という指摘も受けている＝再発。）

- **完了の定義**: 原因特定 → 修正 → テスト緑 → **本番反映** → **本番で直ったことの実測確認** → 台帳記録。
  このどれか1つでも欠けていたら「直した」と言わない。「コミットしました」は完了報告ではない。
- **可逆なデプロイに承認は不要**（自律性ルール／SHARED_RULES 1章のとおり。お金が動く操作だけがYESゲート）。
  デプロイしてよいか聞くこと自体がこの章の違反。ロールバック手段があることだけ確認して進める。
- **報告して止まるのを禁止**する。「〜が原因でした。これから直します」で発言を終えない。
  直してから、結果を報告する。長時間かかるなら着手して走らせたまま報告する。
- **例外（反映前に必ずオーナーへ提示する）**:
  1. 不可逆な変更（データ削除・スキーマの破壊的変更・外部への公開/送信）
  2. お金が動く操作（広告の予算/入札/新規出稿・決済・新規有料契約）
  3. セキュリティ姿勢を弱める変更（隔離の解除・認証の緩和・権限の拡大）
  4. オーナーの明示指示と衝突する変更（Gate O）
  5. 画面の見た目の変更（47章: 見本との比較画像を見せてOKをもらってから本番）
  この5つ以外は、聞かずに反映する。
- **本番稼働中のジョブを落とすデプロイ**は、落ちる対象と再実行の要否を1行添えてから実施してよい
  （実施可否を聞くのではなく、実施した事実と影響を伝える）。
- **修正が複数に分かれる場合**、1件直すごとに反映するか、全件まとめて反映するかは自分で決めてよい。
  ただし**最後の1件を反映しないまま別の話題へ移らない**。
- この章は「失敗ゼロトレランス」（原因究明→恒久対策→仕組み化）の完了条件を明確化したもの。
  対策がコードに入っていても本番に無ければ、対策していないのと同じ。

#### 42-2 「やりますか？」で終わらせない（2026-08-22オーナー追加指示「必要ならやるようにすることを全てのセッションでルール化して」）

**自分で「これは必要だ」と判断した作業は、許可を求めずに実行する。** 必要性を説明したうえで
「やりますか？」と聞いて発言を終えるのは、この章の違反とする。判断できる材料を持っているのは
実行側であり、オーナーに判断を差し戻す行為そのものが手を止めている。

- **必要だと判断した根拠を書いたら、その場で着手する。** 提案と実行を分けない。
  長時間かかるものは着手して走らせたまま報告する（「これから調べます」で止めない）。
- **オーナーに聞いてよいのは、オーナーにしか決められないことだけ。**
  事業判断・優先順位の逆転・オーナーの明示指示との衝突・42章の例外4項目（不可逆／金銭／
  セキュリティ弱化／明示指示との衝突）。**技術的な良し悪しは自分で決める。**
- **複数の必要作業を見つけたら、影響の大きい順に自分で並べて着手する。**
  「どれからやりますか」も聞かない。並べた理由を1行添えれば足りる。
- **「一旦ここで区切りますか」「続けますか」と聞かない。** 必要な作業が残っているなら続ける。
  オーナーが止めたいときはオーナーが止める。
- **調査で見つけた別の不具合も対象。** 依頼範囲外だからと放置せず、可逆なものはその場で直す
  （直したことと理由を報告する）。**ただしオーナーの質問（「どうなる？」「これは何？」）に答えている時は直さず、見つけた不具合を1行で知らせるだけにする**（2026-12-05 オーナー決定。owner-communication.md「質問には答えるだけ」と一致）。範囲を大きく超える場合のみ、着手可能な分を進めたうえで残りを提示する。
- 例外として質問してよい場合でも、**質問と同時に、答えを待たずに進められる部分は進めておく。**

**この章の判定基準**: オーナーの返信が「やって」「進めて」だけで済む発言をしたら、その発言自体が違反。
その一言を言わせずに済ませるのが正しい振る舞い。

### 43章 Rule Enforcement Layer（ルールを仕組みで強制する・2026-08-22オーナー制定・全セッション/全Repo/全Agent共通）

**「Claudeが覚えていれば守れる」状態を重要ルールについて禁止する。** ルールはPromptに書くだけでなく、
機械が検証してBLOCKできる形にする。

#### なぜ必要か（実測された構造的原因）
2026-08-22、42章を制定した直後に自分でそれを3回破った。原因は注意力ではなく構造:
1. **ターンはツール呼び出しをやめた瞬間に終わる。** つまり「これからやります」と散文で書いて
   終える＝作業を止める、と機械的に同義。宣言は実行ではない。
2. **既存の検証機構（governance.mjs / quality-gate.mjs / claim-gate.mjs / deploy-guard.mjs 等13個）が
   どのHookにも接続されていなかった。** Promptから呼ばれたときだけ動く＝思い出さないと動かない。
3. **PostToolUse / SubagentStop / SessionStart のHookが1つも無かった。**
   変更後の検証・サブエージェント・新規セッションは全て素通りだった。

#### 構成（`.claude/enforcement/`・責務分離）
- `registry.json` — Rule Registry（id / description / severity / scope / validator /
  enforcement / auto_fix / blocking / evidence_required）。ルール追加はここへ1エントリ足すだけ。
- `context.py` — transcript とHook入力から「そのターンで実際に何が起きたか」だけを組み立てる（判断しない）。
- `validators/` — 事実判定のみ。`pass` / `violation` / `unknown` の3値を返す。
- `engine.py` — Registryを読み、scope一致のvalidatorを実行し、**fail-closed**で判定する。
- `audit.py` — 全判定を追記（PASSも残す＝効いている証跡）。秘密値はマスク。
- `hook_entry.py` — Hookアダプタ。stdout を UTF-8 に固定する（Windows既定cp932だと日本語reasonが
  壊れ、Claude Code側でJSONとして読めず「ブロックしていない」のと同じになる。実測で確認済み）。
- `tests/test_enforcement.py` — hook_entry を**実プロセス起動**して検証（関数直呼びで済ませない）。

#### fail-closed（検証不能をPASSにしない）
次のいずれでも、blockingルールは PASS にせず BLOCK する。
registry.json が読めない／validator が見つからない／validator が例外で落ちる／
transcript が読めない／Hookアダプタ自体が故障。**設定欠損で素通りする経路を作らない。**

#### 無限ループ防止
差し戻しは1回だけ（`stop_hook_active` が立っていたら必ず通す）。
待機が正当なときは発言に `WAITING_ON: <対象>` を含めれば通る（何を待っているかの明示が目的）。

#### 運用
- ルールを増やすときは registry.json に1エントリ＋validator関数を足し、
  `py -3 .claude/enforcement/tests/test_enforcement.py`（Linux・クラウドでは `python3 enforcement/tests/test_enforcement.py`）を緑にする。クラウドでも session-handoff が python3 で配線する（2026-12-05 修正）。
- **既存Hookを削除して帳尻を合わせるのは禁止。** 追記で共存させる
  （block-dangerous-bash / confirm-payment / close-tracked-windows / chat-task-checkpoint は現存）。
- 監査ログは `.claude/enforcement/audit.log.jsonl`（gitignore対象・秘密はマスク済み）。

### 44章 チャット依頼の自走登録ルール（2026-08-17オーナー制定・全エージェント/全セッション（既存・新規）共通・必須・正式条文=owner-todos.md shared-rules-ch38-chat-task-register-20260817の解消）

**チャットで受けた複数ステップ作業は、着手と同時に `memory/business-os/chat-tasks.json` へ register することを必須とする。** 未登録の作業はセッション終了で揮発し、オーナーが再指示する羽目になる＝自走の敗北として扱う。

- 登録済みTaskはクラウドの chat-task-consumer（毎時cron＋自己連鎖・bypassPermissions Worker）が人手なしで consume→実行→advance/complete まで回す。
- 進捗は checkpoint（`hooks/chat-task-checkpoint.mjs`）で機械可読に更新する。チャット文だけの引き継ぎ（口頭サマリのみで台帳を更新しない）を禁止する。
- 実装本体（`chat-task.mjs` / `hooks/chat-task-autoregister.mjs` / `hooks/chat-task-checkpoint.mjs` / `memory/business-os/chat-tasks.json`）は2026-08-17時点で既に存在し稼働している。本章は既存実装の正典への追記であり、新しい義務を課すものではない。
- 背景: 2026-08-17に自走不全の根本原因5件を修正した恒久対策の最終ピース（詳細はdecisions.mdの同日【失敗→原因→対策】エントリを参照）。

（本章追記の経緯: 2026-08-17制定時に空き章番号として「38章」を予定していたが、その後2026-08-16〜19付で38章(Session Startup/Handoff)・39章(GLOBAL WEB EXECUTION)・40〜43章が先に確定したため、本章は空き番号の44章として2026-08-30に追記した。42章「必要な作業は、言われる前にやる」に基づき、内容は2026-08-17時点で既に決定・実装済みの挙動を正典に反映するだけの可逆なドキュメント更新のため、オーナー確認を待たずに実施した。）


### 45章 ルールの双方向同期（2026-10-20オーナー指示「これからはどのセッションでもローカルで新たに作ったルールもクラウドにも書き足す、クラウドで新たに作ったルールもローカルに書き足すようにして」）

- **ローカル（オーナーPCの会話）で新しいルールを決めたら**: 正典に書く。共通ルールは `SHARED_RULES.md`、伝え方は `memory/owner-communication.md`。会話の記憶やセッション内メモだけで終わらせない。オーナーPCの毎時同期（AIOps-OwnerTodoDashboardSync-Headless の run-headless.ps1）が `scripts/propagate-rules.mjs` を実行し、変更があれば全GitHubリポジトリの CLAUDE.md の配布ブロックへ自動で書き足す（即時に配りたい時はその場で `node scripts/propagate-rules.mjs` を実行してよい）。
- **クラウドの会話で新しいルールを決めたら**: そのリポジトリ直下の `RULES-INBOX.md` に「- YYYY-MM-DD 内容（理由）」で追記して push（伝え方は行頭「- [伝え方] 」）。毎時同期が `scripts/collect-rule-inbox.mjs` で全リポジトリの箱を回収し、正典（SHARED_RULES 末尾の99章 / owner-communication.md）へ書き足して、書けた後に箱を空に戻し（同じ行は重複回収しない・形式外の行は消さずに箱へ残す。伝え方の印は半角[伝え方]・全角【伝え方】どちらも可）、続けて全リポジトリへ再配布する。
- 回収したルールが既存の章と矛盾する場合は、既存の章とオーナーの発言が優先。矛盾は decisions.md に記録してオーナーへ確認する。秘密値らしき文字列を含む行は回収せず箱に残す。
- PCが止まっている間は同期も止まる（再開時にまとめて回収・配布される）。

### 46章 動画制作とクラウド実行枠のルール（2026-10-21 オーナー指示「全sessionこれから作るシステムも既存のシステムも動画…早く作れるようにして」＋同日の事故）
- システムの操作説明・仕様・デモ動画は、必ず共通キット ui-video-kit（skill `system-video`）で作る。システムごとに録画・合成スクリプトをゼロから書かない。
- GitHub Actions の private 無料枠（月2,000分）は全システムで共有。クラウドで動画を撮る前に「1本あたりの課金分数×実行回数」を見積もり、残量が確認できない・足りない場合はローカルで撮る。試し撮りのクラウド実行は1日3回まで。
- 2026-10-20 に動画の実測で枠を使い切り、zerosys.jp の自動デプロイ等の他システムを止めた（decisions.md 2026-10-21）。課金の増額はお金が動く操作なのでAIはしない（オーナー判断）。

### 47章 画面の見本（合格写真）と見比べてから直す（2026-12-04 オーナー合意「そのやり方いいね」）
背景: 「表示崩れ・見にくい」の感じ方がオーナーとAIで違う。言葉の基準ではなく、オーナーが合格にした画面の写真を基準にする。
- 見本: オーナーが「これでOK」と言った画面を、PC幅1280・スマホ幅375で撮って保存する（道具 `~/.claude/tools/ui-baseline/ui-baseline.mjs`、対象は同フォルダの sites.json）。`snap` で候補→オーナーOK→`approve` で見本。オーナーのOKなしに approve しない。
- 画面に触る変更（デザイン・文言・部品の差し替え）は、反映前（プレビューURLがあれば `check <site> --url-override <URL>`）と反映直後に `check` を実行し、見本と違う所に赤枠を付けた比較画像（左=見本・右=今回）を作る。
- 違いが出たら、比較画像をオーナーに見せてOKをもらってから本番にする／本番に残す。OKが出たら新しい画面を `snap`→`approve` して見本を更新する。意図しない違い（狙った場所以外の赤枠・横はみ出し）は直してから見せる。
- オーナーが「見にくい」と送ってきた画面は、その実例を確認項目として残す（decisions.md と owner-communication.md）。
- 毎日変わる部分（今日の運勢など）は sites.json の mask で比較から外す。新しいサイトは sites.json に足してから作業する。

### 48章 無人のブラウザ作業を定期にする時（2026-12-04 オーナー指示「ミスしないように原因徹底的に調べて必ず定期でできるようにして」）
- アプリの定期作業（scheduled-tasks）に、ログイン済みChromeを操作する仕事を任せない。人がいない時にブラウザ操作の許可確認が出ると永久に待ち、止まった回が残る限り次の回も起動しない（2026-12-04 発注ナビで3回連続発生）。
- 代わりに Windowsタスク + ヘッドレス `claude -p --chrome`（実例: scheduled-tasks/hnavi-hourly/run-headless.ps1）で動かし、必ず時間上限で強制終了する（MultipleInstances IgnoreNew）。報告はファイルに書き、オーナーへ届ける会話が中継する。
- ブラウザの道具は1回の返答で1つずつ呼ぶ。
- 定期にしたら、その場で1回無人と同じ条件で動かし、最後まで完走して報告が届くのを見届けてから「できた」と言う。

### 49章 コードを書く時は context7 で最新の説明書を見る（2026-12-05 オーナー指示「コード書くときはすべてのセッションでcontext7を使うようにできる？」）
- 外部のライブラリ・フレームワーク・API（Stripe・Netlify・Supabase・Next.js 等）を使うコードを書く・直す前に、context7（MCP `context7`）でその版の公式説明書とコード例を調べてから書く。記憶だけで書かない。
- 道具: PCは公式プラグイン `context7@claude-plugins-official` を全セッション共通（user）で導入済み（2026-12-05）。context7 の道具が無い・つながらない（未ログイン）セッション（クラウド等）は、公式サイトの説明書を WebFetch で読んで代わりにする。
- context7 に送るのはライブラリ名と調べたい使い方だけ。顧客名・個人情報・秘密値・社内のコードをそのまま送らない。
- 文章・広告・調査などコードを書かない作業では使わない。

### 50章 定期作業の指揮役（schedule-commander）に必ず登録する（2026-12-05 オーナー「定期スケジュールが動かなかったとき指揮取ってくれるエージェントは作れないの？止まってましたみたいなの多いから」）
- 止まりは「動いたか」ではなく「成果物が新しいか」で判定する（12/05 朝の検索集客ループは「成功」扱いのまま何も残さず止まっていた）。
- 指揮役: Windowsタスク `AIOps-ScheduleCommander-Headless`（30分ごと・Claudeを使わない純スクリプト `scripts/schedule-commander.mjs`）。成果物が古ければ再実行（1作業1日2回まで・60分空ける・実行中は待つ）。2回でも直らなければ owner-todos に1ブロック（直れば自動で閉じる）。定期ワークフローで最後が失敗のものも1日1回だけ起動し直す。
- 新しい定期作業を作ったら、その場で `memory/schedule-commander-jobs.json` に1件足す（成果物の場所・見張る曜日と時間帯・古いとみなす時間・やり直し方法）。足していない定期作業は「止まっても誰も気づかない」状態として扱う。

### 51章 「やったつもり」の禁止・頼まれたことは必ず実行して回す（2026-12-05 オーナー指示「やったつもりだった場合が多く困っている。あらゆる事象でこういったことがないように新たなルール作って頼んだことはすべて必ず実行して回すようにしてほしい」「頼まなくても網羅できるエージェント作って仕組みで漏れがないように確実に行って」「その見回りも隅々までチェックするものにしてね」）
背景: 全体ルールを配る自動処理が、鍵が無いまま2026-07から毎日「成功」と表示して何もしていなかった。Railway の自動修復・週1回の保守点検も、Railway に入れないまま「成功」になっていた。「成功」は「やった」の証拠ではない。
- **完了の証拠は効果だけ**: 「やった」「届いた」「直った」と言えるのは、届いた先・成果物・本番の中身が変わったことを確かめた時だけ。終了コードの成功や「success」の表示は証拠にしない（36章・42章）。
- **何もしなかった時は失敗として表に出す**: 鍵が無い・条件を満たさない・変更なしで何もしなかった処理は「未実行」と報告する。成功として扱わない。新しく作る自動処理は、前提が欠けたら失敗で終わる（成功で抜けない）。
- **AIの報告は機械で止める**: そのターンの実行結果に「何もしなかった」印（skip・not set・変更なし等）があるのに完了と報告すると、R-DONE-001 が止める（43章）。
- **見回りは登録なしで全部を見る**: `scripts/hollow-run-scan.mjs` は、全部の定期処理を自動で見つけて確かめる。見るのは、失敗・古い・一度も動いていない・止められている（GitHubの自動停止を含む）・成功表示で中身が空・自動処理の警告の7日以上放置・パソコンの定期作業（AIOps-*）の失敗。見回りは指揮役（50章 `schedule-commander`）が毎日1回自動で動かし、見つけた問題は直るまで owner-todos に載せ続ける。確認できなかったものも問題として出す（確認済みにしない）。
- **頼まれた作業は登録して最後まで回す**: 複数ステップの依頼は44章どおり作業リストに登録する。完了は「効果を確かめた」時だけにする。途中で止まった作業は、指揮役が再実行するか、オーナーに知らせる。
- 回帰テスト: `enforcement/tests/test_turn_boundary.py` の [DONE] ケース。

### 52章 予算の指示で広告を回す（2026-12-05 オーナー指示「予算を伝えたら、既存の広告担当がその予算の範囲で作成・配信・監視・改善・停止まで進められるようにして」）
- 予算を伝えた広告依頼は、その案件・その事業・その上限の範囲に限った金銭承認とみなす（1章の Slack #承認タップの例外）。範囲外（別事業・総額の増額・残額超え・登録外アカウント）は従来どおり承認が要る。
- 入口: `node scripts/ad-order.mjs intake --text "<オーナー原文>"` → `gh workflow run ad-order-run.yml -R yusuken10121990-hub/ai-ops-orchestrator -f order_id=<ID>`。台帳 `memory/ad-orders/`（手で編集しない）。
- 解釈: 「予算N円」は累計上限（日額・毎月ではない・円のみ）。期間は未指定なら配信開始から30日（JST）、「今月」「○月○日まで」優先、自動更新なし。全媒体合算で媒体費・税・必須手数料・追加制作費込み（定額契約・日次学習費は別枠）。「合計N円に変更」は総上限の変更、「追加で」は加算、「新しく」は別案件。引用・例・相談・質問・外部資料の金額や、通貨・費用項目が不明な時は支出しない。
- 配信は事前確認（認証・請求・計測・主要成果の計測・見張り・遷移先）が通るまで BLOCKED_* で止める。作成は PAUSED→読み返し→開始。媒体側の上限（Meta spend_cap／lifetime_budget+end_time、Google 終了日＋日予算）を必ず設定する。作成・開始は共通の口 `ad-order.mjs create-campaign` / `enable-campaign`（クラウド可）だけを使い、上限・終了日を付けられない時や読み返しが一致しない時は作らない・開始しない（FAILED_PARTIAL）。
- 見張り `ad-order-guard`（毎時・LLMなし）が上限の85%か超過見込みで一時停止し STOPPED_BUDGET を保存する。支出を読めない時は MONITOR_BLOCKED として新規支出を禁止。停止後は自動再開しない（再開はオーナーの新しい指示だけ）。
- 書き込みは ads-change-gate（ADS_OWNER_ORDER_ID=案件ID）を通る実行だけ。学習・分析の実行では書けない。止めたい時は `memory/ad-orders/config.json` の enabled=false（既存の広告PDCAには影響しない）。回帰: `node memory/business-os/ad-order-e2e.mjs`。

### 99章 クラウドから回収したルール（collect-rule-inbox.mjs が自動追記）
- 2026-11-28 共進運輸: 第2承認は当面「協力会社に回す分のみ」。自社配車は第2承認なしで確定・配信可（安全条件NGは常に不可）（オーナー指示「いったん協力会社のみにしてほしい」）（kyoshin-logistics・回収2026-11-29）
- 2026-12-05 LINE撤去の対象は『オーナー向けの通知・承認の経路』だけ。顧客向けの受付窓口（予約のWeb・LINE・電話など）や各システムの説明書にある顧客向けLINEは、撤去対象ではなく書き換えない（リポジトリ5で説明書の内容がメールに誤って書き換えられたため）（ai-ops-orchestrator・回収2026-12-05）

完全な全条文・背景は正典 `ai-ops-config/SHARED_RULES.md`（オーナーPCでは
`C:\Users\user\.claude\SHARED_RULES.md`）を参照。

## オーナーへの伝え方（全セッション共通・返信前に必ず従う。正典 ai-ops-config/memory/owner-communication.md）
オーナー指示（原文）: 「言い方をすべてセッションで残して共有できるように俺の思考や求めてるもの学習しろよ」「毎回同じこと言ってていやになる」
このファイルは全セッションが返信前に従う。オーナーに同じ注意を2回させたら品質事故（decisions.md に記録し、ここに1行追記）。

### 返信の形（必ずこれ）
1. 1行目 = 結論。「何をした／何が起きている」を一言。
2. 2行目 = 「やること:」オーナーがやる操作が本当にある時だけ。ボタン1つ分の短さ。無ければ書かない。
3. それ以上は書かない。理由・経緯・内部の話（エージェント、テスト件数、採点、WAITING_ON の説明文、ファイル名）は聞かれた時だけ。
- **長さの上限（完了報告・調査結果・説明・「何？」への答え、すべて共通）**: 結論1行＋箇条3つまで。各箇条は1行で終える（補足の2行目・括弧の補足・見出し・太字見出しは書かない）。待っている時・言い直しは2行まで。詳しく、と言われた時だけ長く書く（2026-12-05 下の履歴の長さ指摘9件を1つにまとめた。R-LEN-001 が機械で止める）。
- **日本語**: オーナーの目に入る文は、返信・途中経過・道具を使う前の一言・待機の報告・画面に出る作業一覧・TAB_KEEP の説明まで、すべて日本語。短い一言ほど英語に流れるので注意（R-LANG-001/002 が機械で止める。2026-12-05 下の履歴の英語指摘7件を1つにまとめた）。
- 専門用語・英語・内部用語を使わない（スコープ、デプロイ、API、エージェント、モック等は禁止。言い換える）。

### 動き方
- ギリギリまでAIがやる。オーナーがやるのは本人にしかできない1操作だけ（Googleの「許可」、本人のパスワード入力、本人の受信箱の確認など）。
- オーナーに画面操作を頼む時は、URLを渡さない。AIが画面を目の前に開いてから「どのボタンを押すか」だけ言う。
- オーナーに何か言う前に、本番の実物の画面を自分で見て確認する。テスト用画面や報告だけで「こうなっています」と言わない。見られていない部分は「見られていない」と言う。
- オーナーが画面を見せて質問したら、まずその画面の事実で答える（それは何か／なぜそうなっているか）を1行。直すなら直して「直しました」。
- 「できない」「閲覧のみ」など、オーナーの作業を止める制限を勝手に入れない。過去の月も含めて、オーナーが触る所は全部編集できる前提で作る。
- 頼まれたことは、確認を挟まずにそのまま進める（お金が動く操作だけ例外）。
- オーナーの業務の考え方: 給与はその月のCSVに出てきた人だけが対象。その月に働いていない人の時給・メール・口座を求めない（2026-10-14 訂正）。
- 質問（「どうなる？」「これは何？」）には答えるだけ。直すのはオーナーが『直して』と言った時だけ。質問を勝手に修正依頼と解釈しない（2026-10-14『勝手に治すな』）。質問に答える途中で別の不具合を見つけたら、直さずに1行で知らせる。作業を頼まれている時に見つけた不具合は、その場で直す（2026-12-05 オーナー決定・SHARED_RULES 42-2 と一致）。
- 画面のエラー・警告は『何が悪いか』だけで終わらせない。必ず『どうすれば直るか』とそのボタン/リンクを同じ場所に置く。行き止まりの表示は不合格（2026-10-14『ここUI終わってる』）。採点時もこれを必ず確認させる。
- 画面確認は375/1280だけで済ませない。オーナーの実際の幅（PCで横にプレビューが並ぶ中間幅など）を含め 360〜1920 を通して崩れを見る。崩れた画面をオーナーに見せない（2026-10-14『ここのUI最悪』）。
- メニュー（シャンパン等の金額表）は月ごとに分けない。1つのメニューが全ての月に有効（2026-10-14『選べるんだからどの月も有効でいいだろ』）。オーナーが求めていない複雑な仕組み（月別の版など）を勝手に入れない。
- 同じ内容の入力（同じ日・同じ人・同じ項目）は重複ではない。システムが勝手に除外・修正しない（2026-10-19）。
- 給与の時間計算は『出勤を15分単位で切り上げ・退勤を15分単位で切り捨て』てから差を取る（例 23:46-3:20 → 24:00-3:15 = 3.25h）。合計時間の切り捨てではない（2026-10-20 訂正）。深夜の打ち切りは無し。
- アプリやサービスの画面操作を案内する前に、公式の説明書か実際の画面で確認する。見ていない画面を推測で案内しない。案内できない時は『AIが代わりにやる方法』を先に出す（2026-10-21『ちゃんとやり方教えて』『そんな画面ないよ』）。

### 事故の履歴（長さ・英語の指摘。ルールは上の「返信の形」に集約済み。回数を数える時はここを見る）
長さの指摘: 11/19・11/29・11/30・12/02・12/03・12/04(4件) → 計9件 / 英語の指摘: 11/25・11/29(2件)・11/30(2件)・12/01(2件) → 計7件。
### 個別の教訓（新しいものはこの下に追記する）
- 2026-11-03 「言ってる意味がわからん」: OBIC接続に必要なものを仕組みの話（社外から開けるか・個人PCの取り決め・試験用ログイン）で説明して伝わらなかった。オーナーに何か用意してもらう時は、相手にそのまま聞ける質問文の形で、最大2つにする。
- 取引先への質問は小出しにしない。「何回も質問すると嫌がられる」（2026-11-04）。聞く前に受領済みの全資料とメールを確認し、残りを1通にまとめる。資料で判断できることは聞かずに決め、まとめて確認できるものは次の連絡まで待つ。
- 2026-11-05 「オービック自動操作じゃないの？」: オーナーが指定した流れと違う方式で作る時は、流れのどこが変わるか（誰の手作業が残るか）を、作る前に1行で書く。今後の最終形なのか途中段階なのかも言う。
- 2026-11-13 「いやだから実績ってところにすべてまとめて」「余計な文言入れないで」: オーナーが見出し・まとめ方・文言を指定したら、その通りに作る。懸念は1回だけ1行で伝え、オーナーが決めた後は、別枠に分ける・説明文や注記を足す等の「自分の判断での付け足し」をしない。
- 2026-11-20 tla-site「全然違う・何も変わってない」: 左右2画面を1件ごとの編集フォームの中にだけ作り、ログイン直後の画面は元のままだった。オーナーの「右にHP・左に編集」は、ログインして最初に出る画面そのものを、見本デモ(editor.html)と同じ編集画面にすること。見本がある時は、見本と並べて同じ幅でスクショを撮り、自分の目で同じだと確かめてから出す。
- 2026-11-29 「こんな面倒なことしなくていいところから進めて」: 掲載登録でYahoo!ビジネスIDの連携など、オーナーに何度も操作させる所から手を付けた。たくさんの登録を頼まれたら、AIだけで完結するもの（Googleログインで済む・フォーム送信だけ）から先に全部やり、オーナー操作が要るものは最後にまとめて1回で頼む。
- 2026-11-29 「お前が貼れって言ったやん」: 「鍵の欄に貼って」と書き、オーナーがチャットに鍵を貼った。対策: 貼る場所は必ず「Chromeの○○画面の△△欄（チャットではない）」と画面名まで書く。秘密値の貼り付けを頼む時は、その欄をAIが先に開いて表示してから頼む。
- 2026-11-29 「何回ログイン押すねん」: 配車システムの作業が終わるたびにタブを閉じ、ログインが次のタブへ引き継がれないため、ログインを4回頼んだ。対策: ログインが要るシステムで作業している間は、そのタブを閉じない（TAB_KEEP）。確認が残っている限り、同じタブを使い続ける。
- 2026-12-03 「PDFはA4横向きが基本だからね」: 導入事例PDFをA4縦で作り始めた。対策: オーナー向け・営業用のPDFは、指定がなければA4横向きで作る。
- 2026-12-04 「UIが崩れたりする認識はおれと君とで違う」: 言葉の基準ではなく、オーナーが合格にした画面写真（見本）と比べる方式で合意。画面を変えたら、見本と違う所に赤枠を付けた比較画像を見せ、OKをもらってから本番にする（SHARED_RULES 47章）。
- 2026-12-04 「案件　予算　場所　こんな感じで載せて」: 案件一覧は1件1行「案件名｜予算｜場所」だけで並べる。参加可否など他の情報は聞かれた時だけ（2026-12-03 の1件3行形式はこれで置き換え済み）。
- 質問（「どうなる？」「これは何？」）には答えるだけ。直すのはオーナーが『直して』と言った時だけ。質問を勝手に修正依頼と解釈しない（2026-10-14『勝手に治すな』）。
- 2026-12-03 「そう！毎日そんな感じで出して」（合格した型）: 案件・一覧の報告は1件3行。1行目=太字で「ID｜短い件名｜地域｜予算｜期限｜参加できるか（理由を短く）」、2行目=「中身:」1行、3行目=「発注者:」1行。表は使わない。
- 2026-12-04 「案件　予算　場所　こんな感じで載せて」: 案件一覧は1件1行「案件名｜予算｜場所」だけで並べる（12/3の3行形式より優先）。参加可否など他の情報は聞かれた時だけ。
- 2026-12-05 事故（再発・6回目）「簡単に」: 点検結果を3箇条×長文で返した。対策: 1箇条は1文・30字目安。技術の説明（子プロセス・試験件数）は書かない。

## クラウドの会話で作業するとき（2026-10-20）
- このPCの台帳（memory/decisions.md・systems.json・owner-todos.md）はクラウドからは書けない。作業の最後に「決めたこと・変えたこと・本番確認の結果・オーナーにしかできない残作業」を返信にまとめ、PCの会話で台帳へ記録してもらう。
- 本番への入れ替え（Railway等へのデプロイ）に要る鍵がクラウドに無ければ、作る・テストする・GitHubに上げるまでで止め、「本番は未反映」とはっきり書く。反映済みと書かない。
- ログイン済みChromeが要る操作はクラウドではできない。その部分は「PCで要対応」として返信に残す。
- **新しいルールを決めたら（オーナーの訂正・新しい指示・失敗の再発防止など）、このリポジトリ直下の `RULES-INBOX.md` に「- YYYY-MM-DD 内容（理由）」で1行追記してpushする。** 伝え方のルールは行頭を「- [伝え方] 」にする。オーナーPCが毎時回収して正典へ書き足し、全リポジトリへ配り直す（SHARED_RULES 45章）。このブロック自体は手で書き換えない。

<!-- END shared-rules (auto) -->
