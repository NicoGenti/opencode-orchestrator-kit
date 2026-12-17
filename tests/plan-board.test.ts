import { describe, expect, test, afterAll } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

/**
 * scripts/plan-board.py — regressione del tool deterministico della board dei piani.
 *
 * Il tool e' l'unico modo autorizzato per creare, spostare e normalizzare i file di piano
 * (contratto: AGENTS.md "Plan Board Lifecycle & Owner Contract", convenzioni: plan/README.md).
 * Questi test fissano il suo contratto osservabile — exit code, JSON, codice di errore, effetto
 * sul filesystem — su board usa-e-getta create con mkdtemp. Nessun caso legge o scrive la board
 * reale del repo (`plan/` e' git-local e puo' contenere piani legacy non conformi).
 *
 * Ogni caso costruisce la propria board: l'ordine di esecuzione non conta.
 * Interprete: `PB_PYTHON` se impostato, altrimenti `python3` o `python`; se nessuno dei due
 * esiste il blocco viene saltato (mai fail) — su questa macchina `python` = 3.14 nativo.
 */

const REPO_ROOT = join(import.meta.dir, "..");
const SCRIPT = join(REPO_ROOT, "scripts", "plan-board.py");
const COLUMNS = ["draft", "in-progress", "qa", "complete"] as const;

function pythonBin(): string | null {
  for (const cmd of ["python3", "python"]) {
    if (spawnSync(cmd, ["--version"], { stdio: "ignore" }).status === 0)
      return cmd;
  }
  return null;
}

const PY = process.env.PB_PYTHON ?? pythonBin() ?? "";
const maybe = PY ? describe : describe.skip;

const TODAY = new Date().toISOString().slice(0, 10);

const BODY_OK = [
  "# Probe",
  "",
  "## Goal",
  "",
  "Esercitare la board dei piani.",
  "",
  "## Success Criteria",
  "",
  "- il tool risponde in JSON",
  "",
  "## Scope",
  "",
  "- In: plan/",
  "- Out: sorgenti applicative",
  "",
  "## Safety",
  "",
  "- nessuna cancellazione",
  "",
  "## Inputs Available",
  "",
  "- nessuno",
  "",
  "## Outputs Required",
  "",
  "- un file di piano conforme",
  "",
  "## Test Plan",
  "",
  "- bun test tests/plan-board.test.ts",
  "",
  "## Verification",
  "",
  "- exit 0",
  "",
  "## Notes / Edge Cases",
  "",
  "- solo board temporanee",
  "",
].join("\n");

const boards: string[] = [];
let bodyCount = 0;

/** Crea una board usa-e-getta con le quattro colonne e la registra per la pulizia finale. */
function makeBoard(): string {
  const root = mkdtempSync(join(tmpdir(), "pb-board-"));
  for (const col of COLUMNS) mkdirSync(join(root, col), { recursive: true });
  boards.push(root);
  return root;
}

/**
 * Board annidata due livelli sotto un genitore usa-e-getta: `root / "../../evil"`
 * risolve in `parent/evil`, quindi un eventuale escape cade DENTRO il sandbox del
 * test e la sua assenza e' verificabile senza guardare la tmpdir condivisa.
 */
function makeNestedBoard(): { parent: string; root: string } {
  const parent = mkdtempSync(join(tmpdir(), "pb-trav-"));
  boards.push(parent);
  const root = join(parent, "boards", "plan");
  for (const col of COLUMNS) mkdirSync(join(root, col), { recursive: true });
  return { parent, root };
}

/** Elenco ordinato delle voci di una directory: lo snapshot prima/dopo il CLI. */
function listing(dir: string): string[] {
  return readdirSync(dir).sort();
}

/** Scrive un body fuori dalla board (la board e' la sottocartella `plan/`). */
function writeBody(text: string, name?: string): string {
  bodyCount += 1;
  const p = join(tmpdir(), name ?? `pb-body-${process.pid}-${bodyCount}.md`);
  writeFileSync(p, text, "utf-8");
  return p;
}

type RunResult = {
  status: number | null;
  json: any;
  stdout: string;
  stderr: string;
};

function run(args: string[], root?: string): RunResult {
  const r = spawnSync(PY, [SCRIPT, ...args, "--root", root ?? "", "--json"], {
    encoding: "utf-8",
  });
  const stdout = r.stdout ?? "";
  let json: any;
  try {
    json = JSON.parse(stdout);
  } catch {
    json = null;
  }
  return { status: r.status, json, stdout, stderr: r.stderr ?? "" };
}

/** Come `run`, ma con una cwd esplicita e senza forzare `--root` (percorsi relativi). */
function runInCwd(args: string[], cwd: string): RunResult {
  const r = spawnSync(PY, [SCRIPT, ...args, "--json"], {
    encoding: "utf-8",
    cwd,
  });
  const stdout = r.stdout ?? "";
  let json: any;
  try {
    json = JSON.parse(stdout);
  } catch {
    json = null;
  }
  return { status: r.status, json, stdout, stderr: r.stderr ?? "" };
}

/** Un piano conforme minimo gia' presente in una colonna (senza passare dal tool). */
function seedPlan(
  root: string,
  column: string,
  stem: string,
  extra = "",
): string {
  const p = join(root, column, `${stem}.md`);
  writeFileSync(
    p,
    `---\nid: ${stem}\ntitle: ${stem}\nstatus: ${column}\ncreated: 2026-01-01\nupdated: 2026-01-01\n` +
      `owner: plan-writer\nexecutor: developer-fixer\n${extra}---\n\n## Goal\n\nseed\n`,
    "utf-8",
  );
  return p;
}

afterAll(() => {
  for (const b of boards) rmSync(b, { recursive: true, force: true });
});

maybe("plan-board.py — contratto check", () => {
  test("board vuota con le quattro colonne: ok, zero errori, zero warning", () => {
    const r = run(["check"], makeBoard());
    expect(r.status).toBe(0);
    expect(r.json?.ok).toBe(true);
    expect(r.json?.errors).toEqual([]);
    expect(r.json?.warnings).toEqual([]);
  });

  test("root inesistente: missing-root ed exit 1", () => {
    const r = run(["check"], join(tmpdir(), "pb-board-does-not-exist"));
    expect(r.status).toBe(1);
    expect(r.json?.errors?.map((e: any) => e.code)).toContain("missing-root");
  });

  test("status diverso dalla cartella: status-folder-mismatch ed exit 1", () => {
    const root = makeBoard();
    const p = seedPlan(root, "qa", "0008-drift");
    writeFileSync(
      p,
      readFileSync(p, "utf-8").replace("status: qa", "status: draft"),
      "utf-8",
    );
    const r = run(["check"], root);
    expect(r.status).toBe(1);
    expect(r.json?.errors?.map((e: any) => e.code)).toContain(
      "status-folder-mismatch",
    );
  });

  test("file legacy senza frontmatter: solo warning, exit 0", () => {
    const root = makeBoard();
    writeFileSync(
      join(root, "draft", "0007-legacy.md"),
      "# Legacy\n\nSenza frontmatter.\n",
      "utf-8",
    );
    const r = run(["check"], root);
    expect(r.status).toBe(0);
    expect(r.json?.warnings?.map((w: any) => w.code)).toContain(
      "legacy-no-frontmatter",
    );
  });
});

maybe("plan-board.py — contratto new", () => {
  test("crea il piano e riscrive il frontmatter (verified: true)", () => {
    const root = makeBoard();
    const r = run(
      [
        "new",
        "--id",
        "9001-demo",
        "--title",
        "Demo",
        "--owner",
        "plan-writer",
        "--executor",
        "developer-fixer",
        "--body",
        writeBody(BODY_OK),
      ],
      root,
    );
    expect(r.status).toBe(0);
    expect(r.json?.action).toBe("new");
    expect(r.json?.verified).toBe(true);
    const dst = join(root, "draft", "9001-demo.md");
    expect(existsSync(dst)).toBe(true);
    const text = readFileSync(dst, "utf-8");
    expect(text.startsWith("---\nid: 9001-demo\n")).toBe(true);
    expect(text).toContain("status: draft");
    expect(text).toContain(`created: ${TODAY}`);
    expect(text).toContain("owner: plan-writer");
  });

  test("body senza una delle nove sezioni: body-incomplete, nessun file creato", () => {
    const root = makeBoard();
    const r = run(
      [
        "new",
        "--id",
        "9002-broken",
        "--title",
        "Broken",
        "--owner",
        "plan-writer",
        "--executor",
        "developer-fixer",
        "--body",
        writeBody(BODY_OK.replace("## Verification", "## Verifica")),
      ],
      root,
    );
    expect(r.status).toBe(1);
    expect(r.json?.code).toBe("body-incomplete");
    expect(r.json?.message).toContain("## Verification");
    expect(existsSync(join(root, "draft", "9002-broken.md"))).toBe(false);
  });

  test("id non slug-safe: bad-id", () => {
    const root = makeBoard();
    const r = run(
      [
        "new",
        "--id",
        "9003 bad id",
        "--title",
        "Bad",
        "--owner",
        "plan-writer",
        "--executor",
        "developer-fixer",
        "--body",
        writeBody(BODY_OK),
      ],
      root,
    );
    expect(r.status).toBe(1);
    expect(r.json?.code).toBe("bad-id");
  });

  test("id gia' presente come segmento iniziale di un altro piano: duplicate-id", () => {
    const root = makeBoard();
    seedPlan(root, "draft", "9001-alpha");
    const r = run(
      [
        "new",
        "--id",
        "9001",
        "--title",
        "Duplicato",
        "--owner",
        "plan-writer",
        "--executor",
        "developer-fixer",
        "--body",
        writeBody(BODY_OK),
      ],
      root,
    );
    expect(r.status).toBe(1);
    expect(r.json?.code).toBe("duplicate-id");
  });

  test("target gia' esistente nella stessa colonna: target-exists", () => {
    const root = makeBoard();
    seedPlan(root, "draft", "9005-same");
    const r = run(
      [
        "new",
        "--id",
        "9005-same",
        "--title",
        "Duplicato",
        "--owner",
        "plan-writer",
        "--executor",
        "developer-fixer",
        "--body",
        writeBody(BODY_OK),
      ],
      root,
    );
    expect(r.status).toBe(1);
    expect(r.json?.code).toBe("target-exists");
  });
});

maybe("plan-board.py — contratto move", () => {
  test("draft -> in-progress: verified, status e updated riscritti, vecchio path rimosso", () => {
    const root = makeBoard();
    seedPlan(root, "draft", "9001-demo");
    const r = run(["move", "--id", "9001-demo", "--to", "in-progress"], root);
    expect(r.status).toBe(0);
    expect(r.json?.verified).toBe(true);
    expect(r.json?.from).toBe("draft");
    expect(r.json?.to).toBe("in-progress");
    const dst = join(root, "in-progress", "9001-demo.md");
    expect(existsSync(dst)).toBe(true);
    expect(existsSync(join(root, "draft", "9001-demo.md"))).toBe(false);
    const text = readFileSync(dst, "utf-8");
    expect(text).toContain("status: in-progress");
    expect(text).toContain(`updated: ${TODAY}`);
  });

  test("stessa colonna: already-in-column ed exit 1", () => {
    const root = makeBoard();
    seedPlan(root, "qa", "9001-demo");
    const r = run(["move", "--id", "9001-demo", "--to", "qa"], root);
    expect(r.status).toBe(1);
    expect(r.json?.code).toBe("already-in-column");
  });

  test("piano legacy senza frontmatter: legacy-requires-adopt, nessuno spostamento", () => {
    const root = makeBoard();
    writeFileSync(join(root, "qa", "0007-legacy.md"), "# Legacy\n", "utf-8");
    const r = run(["move", "--id", "0007-legacy", "--to", "complete"], root);
    expect(r.status).toBe(1);
    expect(r.json?.code).toBe("legacy-requires-adopt");
    expect(existsSync(join(root, "complete", "0007-legacy.md"))).toBe(false);
  });

  test("id presente in due colonne: plan-ambiguous, nessuno spostamento", () => {
    const root = makeBoard();
    seedPlan(root, "draft", "9002-alpha");
    seedPlan(root, "complete", "9002-beta");
    const r = run(["move", "--id", "9002", "--to", "qa"], root);
    expect(r.status).toBe(1);
    expect(r.json?.code).toBe("plan-ambiguous");
    expect(r.json?.message).toContain("9002-alpha.md");
    expect(r.json?.message).toContain("9002-beta.md");
    expect(existsSync(join(root, "qa", "9002-alpha.md"))).toBe(false);
  });

  test("id risolto dal solo segmento iniziale del nome file (id-aware find_plan)", () => {
    const root = makeBoard();
    seedPlan(root, "draft", "0006-branching-strategy");
    const r = run(["move", "--id", "0006", "--to", "qa"], root);
    expect(r.status).toBe(0);
    expect(r.json?.verified).toBe(true);
    expect(existsSync(join(root, "qa", "0006-branching-strategy.md"))).toBe(
      true,
    );
  });

  test("colonna inesistente: bad-column ed exit 1", () => {
    const root = makeBoard();
    seedPlan(root, "draft", "9001-demo");
    const r = run(["move", "--id", "9001-demo", "--to", "bogus"], root);
    expect(r.status).toBe(1);
    expect(r.json?.code).toBe("bad-column");
  });

  test("colonna di destinazione inesistente in new: bad-column, niente traceback", () => {
    const root = makeBoard();
    const r = run(
      [
        "new",
        "--id",
        "9001-demo",
        "--title",
        "Demo",
        "--owner",
        "plan-writer",
        "--executor",
        "developer-fixer",
        "--column",
        "bogus",
        "--body",
        writeBody(BODY_OK),
      ],
      root,
    );
    expect(r.status).toBe(1);
    expect(r.json?.code).toBe("bad-column");
  });
});

maybe("plan-board.py — contratto claim", () => {
  test("acquire su card in-progress: memory scritta e acquired: true", () => {
    const root = makeBoard();
    seedPlan(root, "in-progress", "9030-claim");
    const r = run(
      ["claim", "--id", "9030-claim", "--memory", "ses_test-a"],
      root,
    );
    expect(r.status).toBe(0);
    expect(r.json?.action).toBe("claim");
    expect(r.json?.acquired).toBe(true);
    expect(r.json?.memory).toBe("ses_test-a");
    expect(
      readFileSync(join(root, "in-progress", "9030-claim.md"), "utf-8"),
    ).toContain("memory: ses_test-a");
  });

  test("secondo claim con un altro holder: memory-claimed ed exit 1, file byte-identico", () => {
    const root = makeBoard();
    const p = seedPlan(
      root,
      "in-progress",
      "9031-claimed",
      "memory: ses_test-a\n",
    );
    const before = readFileSync(p, "utf-8");
    const r = run(
      ["claim", "--id", "9031-claimed", "--memory", "ses_test-b"],
      root,
    );
    expect(r.status).toBe(1);
    expect(r.json?.code).toBe("memory-claimed");
    expect(r.json?.memory).toBe("ses_test-a");
    expect(readFileSync(p, "utf-8")).toBe(before);
  });

  test("claim su card fuori da in-progress: not-in-progress, nessuna scrittura", () => {
    const root = makeBoard();
    const p = seedPlan(root, "draft", "9032-draft");
    const before = readFileSync(p, "utf-8");
    const r = run(
      ["claim", "--id", "9032-draft", "--memory", "ses_test-a"],
      root,
    );
    expect(r.status).toBe(1);
    expect(r.json?.code).toBe("not-in-progress");
    expect(readFileSync(p, "utf-8")).toBe(before);
  });

  test("read-after-write: un'altra sessione vince fra read e write → memory-claimed con l'holder su disco", () => {
    const root = makeBoard();
    const card = seedPlan(root, "in-progress", "9033-race");
    const script = [
      "import contextlib, importlib.util, io, json, pathlib, sys",
      "sys.dont_write_bytecode = True",
      'spec = importlib.util.spec_from_file_location("plan_board", sys.argv[2])',
      "mod = importlib.util.module_from_spec(spec)",
      "spec.loader.exec_module(mod)",
      "root = pathlib.Path(sys.argv[1])",
      'card = root / "in-progress" / "9033-race.md"',
      "orig = pathlib.Path.write_text",
      "def racing_write(self, data, *args, **kwargs):",
      "    orig(self, data, *args, **kwargs)",
      '    if self.resolve() == card.resolve() and "memory: ses_loser" in data:',
      '        orig(self, data.replace("memory: ses_loser", "memory: ses_winner"), *args, **kwargs)',
      "pathlib.Path.write_text = racing_write",
      "buf = io.StringIO()",
      "with contextlib.redirect_stdout(buf):",
      '    code = mod.cmd_claim(root, "9033-race", "ses_loser", False, False, True)',
      "pathlib.Path.write_text = orig",
      'print(json.dumps({"code": code, "payload": json.loads(buf.getvalue()), "disk": card.read_text(encoding="utf-8")}))',
      "",
    ].join("\n");
    const res = spawnSync(PY, ["-c", script, root, SCRIPT], {
      encoding: "utf-8",
    });
    expect(res.status).toBe(0);
    const out = JSON.parse(res.stdout) as {
      code: number;
      payload: Record<string, unknown>;
      disk: string;
    };
    expect(out.code).toBe(1);
    expect(out.payload).toMatchObject({
      ok: false,
      action: "claim",
      id: "9033-race",
      column: "in-progress",
      memory: "ses_winner",
      code: "memory-claimed",
    });
    expect(out.payload.acquired).toBeUndefined();
    expect(out.disk).toContain("memory: ses_winner");
    expect(readFileSync(card, "utf-8")).toContain("memory: ses_winner");
  });

  test("--memory vuoto dopo strip/'#': bad-argument, nessuna scrittura", () => {
    const root = makeBoard();
    const p = seedPlan(root, "in-progress", "9034-empty");
    const before = readFileSync(p, "utf-8");
    const r = run(
      ["claim", "--id", "9034-empty", "--memory", "   # comment"],
      root,
    );
    expect(r.status).toBe(1);
    expect(r.json).toEqual({
      ok: false,
      code: "bad-argument",
      message: "--memory must not be empty",
    });
    expect(readFileSync(p, "utf-8")).toBe(before);
  });
});

maybe("plan-board.py — contratto adopt", () => {
  test("file legacy: frontmatter creato, titolo dal primo heading, warning dichiarato", () => {
    const root = makeBoard();
    writeFileSync(
      join(root, "draft", "0009-adopt.md"),
      "# Nuovo titolo\n\nCorpo legacy.\n",
      "utf-8",
    );
    const r = run(
      [
        "adopt",
        "--file",
        "0009-adopt",
        "--owner",
        "plan-writer",
        "--executor",
        "developer-fixer",
      ],
      root,
    );
    expect(r.status).toBe(0);
    expect(r.json?.action).toBe("adopt");
    expect(r.json?.verified).toBe(true);
    expect(r.json?.warnings?.map((w: any) => w.code)).toContain(
      "derived-frontmatter",
    );
    const text = readFileSync(join(root, "draft", "0009-adopt.md"), "utf-8");
    expect(text.startsWith("---\nid: 0009-adopt\n")).toBe(true);
    expect(text).toContain("title: Nuovo titolo");
    expect(text).toContain("status: draft");
    expect(text).toContain("# Nuovo titolo");
  });

  test("file gia' conforme: already-has-frontmatter, nessuna riscrittura", () => {
    const root = makeBoard();
    const p = seedPlan(root, "draft", "0010-conforme");
    const before = readFileSync(p, "utf-8");
    const r = run(
      [
        "adopt",
        "--file",
        "0010-conforme",
        "--owner",
        "plan-writer",
        "--executor",
        "developer-fixer",
      ],
      root,
    );
    expect(r.status).toBe(1);
    expect(r.json?.code).toBe("already-has-frontmatter");
    expect(readFileSync(p, "utf-8")).toBe(before);
  });
});

maybe("plan-board.py — root predefinito", () => {
  test("--root omesso: la board e' 'plan' relativa alla cwd, non un path del manutentore", () => {
    const work = mkdtempSync(join(tmpdir(), "pb-cwd-"));
    boards.push(work);
    const root = join(work, "plan");
    for (const col of COLUMNS) mkdirSync(join(root, col), { recursive: true });
    seedPlan(root, "draft", "9100-default");

    const r = spawnSync(PY, [SCRIPT, "check", "--json"], {
      cwd: work,
      encoding: "utf-8",
    });
    const json = JSON.parse(r.stdout ?? "{}");
    expect(r.status).toBe(0);
    expect(json.plans?.draft?.map((p: any) => p.id)).toEqual(["9100-default"]);
  });
});

maybe("plan-board.py — colonne create su richiesta", () => {
  test("new in una colonna assente la crea (niente traceback)", () => {
    const root = mkdtempSync(join(tmpdir(), "pb-py-nodraft-"));
    boards.push(root);
    mkdirSync(join(root, "complete"), { recursive: true });

    const r = run(
      [
        "new",
        "--id",
        "9110-autocol",
        "--title",
        "Auto column",
        "--owner",
        "plan-writer",
        "--executor",
        "developer-fixer",
        "--column",
        "draft",
        "--body",
        writeBody(BODY_OK),
      ],
      root,
    );

    expect(r.status).toBe(0);
    expect(r.json?.ok).toBe(true);
    expect(existsSync(join(root, "draft", "9110-autocol.md"))).toBe(true);
  });

  test("move verso una colonna assente la crea (niente traceback)", () => {
    const root = mkdtempSync(join(tmpdir(), "pb-py-noqa-"));
    boards.push(root);
    mkdirSync(join(root, "draft"), { recursive: true });
    seedPlan(root, "draft", "9111-democol");

    const r = run(["move", "--id", "9111-democol", "--to", "qa"], root);

    expect(r.status).toBe(0);
    expect(r.json?.ok).toBe(true);
    expect(existsSync(join(root, "qa", "9111-democol.md"))).toBe(true);
    expect(existsSync(join(root, "draft", "9111-democol.md"))).toBe(false);
  });
});

maybe("plan-board.py — path traversal guard", () => {
  test("rifiuta --root con segmento '..' (separatore forward)", () => {
    const r = run(["check"], "x/../../evil");
    expect(r.status).toBe(1);
    expect(r.json?.ok).toBe(false);
    expect(r.json?.code).toBe("path-traversal");
  });

  test("rifiuta --root con separatori backslash", () => {
    const r = run(["check"], "..\\..\\evil");
    expect(r.status).toBe(1);
    expect(r.json?.ok).toBe(false);
    expect(r.json?.code).toBe("path-traversal");
  });

  test("rifiuta --root con '..' centrale e finale", () => {
    const r = run(["check"], "a/../..");
    expect(r.status).toBe(1);
    expect(r.json?.ok).toBe(false);
    expect(r.json?.code).toBe("path-traversal");
  });

  test("rifiuta --body con '..' senza creare file", () => {
    const root = makeBoard();
    const r = run(
      [
        "new",
        "--id",
        "9500-trav",
        "--title",
        "T",
        "--owner",
        "plan-writer",
        "--executor",
        "developer-fixer",
        "--body",
        "../evil-body.md",
      ],
      root,
    );
    expect(r.status).toBe(1);
    expect(r.json?.code).toBe("path-traversal");
    expect(existsSync(join(root, "draft", "9500-trav.md"))).toBe(false);
  });

  test("lascia passare un --root assoluto pulito", () => {
    const r = run(["check"], makeBoard());
    expect(r.status).toBe(0);
    expect(r.json?.ok).toBe(true);
  });

  // AC3 matrix (Phase H3, #143 #144 #145). Two shapes, one per sink family:
  //  - move/new write targets (`:268-272`, `:304-308`): resolved under `--root`,
  //    so an absolute `--root` stays first-class (board operating rule) and the
  //    rows below cover a legit relative root, a legit absolute root, both
  //    `..` separators and a resolved escape (symlinked column);
  //  - `--body` (`_contained_body`): an explicit operator path, never
  //    board-relative — `AGENTS.md` "Staging body" and `plan/README.md:28` put
  //    it at `.context/plan-body-<id>.md` while `--root` is the board — so
  //    absolute and relative values are accepted as before, and only an empty
  //    value, a `..` segment (both separators) or a path resolving outside the
  //    parent directory it names is refused. That is the documented divergence
  //    from the unguarded TS port, which parity scenarios never exercise.
  test("assente: --body inesistente resta body-missing, nessun file creato", () => {
    const root = makeBoard();
    const r = run(
      [
        "new",
        "--id",
        "9600-assente",
        "--title",
        "Assente",
        "--owner",
        "plan-writer",
        "--executor",
        "developer-fixer",
        "--body",
        join(tmpdir(), `pb-body-absent-${process.pid}.md`),
      ],
      root,
    );
    expect(r.status).toBe(1);
    expect(r.json?.code).toBe("body-missing");
    expect(existsSync(join(root, "draft", "9600-assente.md"))).toBe(false);
  });

  test("relativo legittimo: --body .context/... e --root plan dalla cwd", () => {
    const work = mkdtempSync(join(tmpdir(), "pb-cwd-body-"));
    boards.push(work);
    const board = join(work, "plan");
    for (const col of COLUMNS) mkdirSync(join(board, col), { recursive: true });
    mkdirSync(join(work, ".context"), { recursive: true });
    writeFileSync(
      join(work, ".context", "plan-body-9601.md"),
      BODY_OK,
      "utf-8",
    );

    const r = runInCwd(
      [
        "new",
        "--id",
        "9601-rel",
        "--title",
        "Rel",
        "--owner",
        "plan-writer",
        "--executor",
        "developer-fixer",
        "--body",
        ".context/plan-body-9601.md",
        "--root",
        "plan",
      ],
      work,
    );
    expect(r.status).toBe(0);
    expect(r.json?.verified).toBe(true);
    expect(existsSync(join(board, "draft", "9601-rel.md"))).toBe(true);
  });

  test("assoluto legittimo: --body esplicito fuori dalla board accettato", () => {
    const root = makeBoard();
    const r = run(
      [
        "new",
        "--id",
        "9602-abs",
        "--title",
        "Abs",
        "--owner",
        "plan-writer",
        "--executor",
        "developer-fixer",
        "--body",
        writeBody(BODY_OK),
      ],
      root,
    );
    expect(r.status).toBe(0);
    expect(r.json?.verified).toBe(true);
    expect(existsSync(join(root, "draft", "9602-abs.md"))).toBe(true);
  });

  test("rifiuta --body con '..' backslash e misto (nessun file creato)", () => {
    const root = makeBoard();
    for (const raw of ["..\\evil-body.md", "a/..\\..\\evil-body.md"]) {
      const r = run(
        [
          "new",
          "--id",
          "9603-trav",
          "--title",
          "Trav",
          "--owner",
          "plan-writer",
          "--executor",
          "developer-fixer",
          "--body",
          raw,
        ],
        root,
      );
      expect(r.status).toBe(1);
      expect(r.json?.ok).toBe(false);
      expect(r.json?.code).toBe("path-traversal");
    }
    expect(existsSync(join(root, "draft", "9603-trav.md"))).toBe(false);
  });

  test("rifiuta --body che nomina una directory (separatore finale)", () => {
    const root = makeBoard();
    const dir = mkdtempSync(join(tmpdir(), "pb-body-dir-"));
    boards.push(dir);
    const r = run(
      [
        "new",
        "--id",
        "9604-dir",
        "--title",
        "Dir",
        "--owner",
        "plan-writer",
        "--executor",
        "developer-fixer",
        "--body",
        join(dir, "sub") + "/",
      ],
      root,
    );
    expect(r.status).toBe(1);
    expect(r.json?.code).toBe("path-traversal");
    expect(r.json?.message).toContain("body root");
    expect(existsSync(join(root, "draft", "9604-dir.md"))).toBe(false);
  });

  test("colonna symlink fuori dalla root: path-traversal (skip se EPERM)", () => {
    const root = makeBoard();
    seedPlan(root, "draft", "9610-escape");
    const outside = mkdtempSync(join(tmpdir(), "pb-outside-"));
    boards.push(outside);
    rmSync(join(root, "qa"), { recursive: true, force: true });
    try {
      // `junction` è l'unico link a una directory creabile su Windows senza
      // privilegi; su POSIX node ignora il type e crea un symlink normale.
      try {
        symlinkSync(outside, join(root, "qa"), "junction");
      } catch {
        symlinkSync(outside, join(root, "qa"), "dir");
      }
    } catch {
      // Windows senza developer mode / policy: il symlink non è creabile,
      // quindi il caso di escape non è esercitabile su questa macchina.
      return;
    }
    const r = run(["move", "--id", "9610-escape", "--to", "qa"], root);
    expect(r.status).toBe(1);
    expect(r.json?.ok).toBe(false);
    expect(r.json?.code).toBe("path-traversal");
    expect(existsSync(join(outside, "9610-escape.md"))).toBe(false);
    expect(existsSync(join(root, "draft", "9610-escape.md"))).toBe(true);
  });

  test("regressione: move legittimo, path del payload invariato (nessun resolve)", () => {
    const root = makeBoard();
    seedPlan(root, "draft", "9620-regressione");
    const r = run(
      [
        "move",
        "--id",
        "9620-regressione",
        "--to",
        "qa",
        "--comprehension",
        "skipped",
      ],
      root,
    );
    expect(r.status).toBe(0);
    expect(r.json?.verified).toBe(true);
    expect(r.json?.path).toBe(join(root, "qa", "9620-regressione.md"));
    expect(existsSync(join(root, "qa", "9620-regressione.md"))).toBe(true);
  });

  // Regression pins (#211, Snyk alert #20): the two mkdir sinks of the tool
  // (`cmd_move` :304, `cmd_new` :341) sit behind the COLUMNS membership check,
  // so a traversal column is refused as `bad-column` (never `path-traversal`)
  // and no directory or file is created outside `--root`. These tests pin the
  // CURRENT behavior on both halves — error code and filesystem state — so the
  // P2 defense-in-depth guards cannot regress it. They are expected to be green
  // immediately: the rejection already exists, nothing is faked to force RED.
  test("--to ../../evil su move: bad-column e nessuna directory fuori dalla board", () => {
    const { parent, root } = makeNestedBoard();
    seedPlan(root, "draft", "9700-trav-to");
    const before = listing(parent);

    const r = run(["move", "--id", "9700-trav-to", "--to", "../../evil"], root);

    expect(r.status).toBe(1);
    expect(r.json?.ok).toBe(false);
    expect(r.json?.code).toBe("bad-column");
    // bersaglio lessicale di `root/../../evil`: `parent/evil`, dentro il sandbox.
    expect(existsSync(join(parent, "evil"))).toBe(false);
    expect(listing(parent)).toEqual(before);
    expect(existsSync(join(root, "evil"))).toBe(false);
    expect(existsSync(join(root, "draft", "9700-trav-to.md"))).toBe(true);
  });

  test("--column ../../evil su new: bad-column e nessuna directory fuori dalla board", () => {
    const { parent, root } = makeNestedBoard();
    const beforeParent = listing(parent);
    const beforeRoot = listing(root);
    const r = run(
      [
        "new",
        "--id",
        "9701-trav-column",
        "--title",
        "Trav column",
        "--owner",
        "plan-writer",
        "--executor",
        "developer-fixer",
        "--column",
        "../../evil",
        "--body",
        writeBody(BODY_OK),
      ],
      root,
    );

    expect(r.status).toBe(1);
    expect(r.json?.ok).toBe(false);
    expect(r.json?.code).toBe("bad-column");
    expect(existsSync(join(parent, "evil"))).toBe(false);
    expect(listing(parent)).toEqual(beforeParent);
    expect(listing(root)).toEqual(beforeRoot);
    for (const col of COLUMNS)
      expect(existsSync(join(root, col, "9701-trav-column.md"))).toBe(false);
  });

  test("colonna symlink fuori dalla root su new: path-traversal (skip se EPERM)", () => {
    const { root } = makeNestedBoard();
    const outside = mkdtempSync(join(tmpdir(), "pb-outside-"));
    boards.push(outside);
    rmSync(join(root, "draft"), { recursive: true, force: true });
    try {
      // stesso pattern del caso move: `junction` su Windows senza privilegi,
      // `dir` (symlink normale) su POSIX.
      try {
        symlinkSync(outside, join(root, "draft"), "junction");
      } catch {
        symlinkSync(outside, join(root, "draft"), "dir");
      }
    } catch {
      // Windows senza developer mode / policy: il caso di escape non e'
      // esercitabile su questa macchina.
      return;
    }
    const before = listing(outside);

    const r = run(
      [
        "new",
        "--id",
        "9702-symnew",
        "--title",
        "Sym new",
        "--owner",
        "plan-writer",
        "--executor",
        "developer-fixer",
        "--column",
        "draft",
        "--body",
        writeBody(BODY_OK),
      ],
      root,
    );

    expect(r.status).toBe(1);
    expect(r.json?.ok).toBe(false);
    expect(r.json?.code).toBe("path-traversal");
    expect(listing(outside)).toEqual(before);
    expect(existsSync(join(outside, "9702-symnew.md"))).toBe(false);
  });
});
