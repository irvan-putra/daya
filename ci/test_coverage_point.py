import json, os, sys, tempfile, unittest
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import coverage_point as cpt

COVERAGE_JSON = {
    "meta": {"format": 3},
    "files": {"tools/x.py": {"summary": {"covered_lines": 9, "num_statements": 10}}},
    "totals": {"covered_lines": 389, "num_statements": 400, "num_branches": 20,
               "covered_branches": 18, "num_partial_branches": 1,
               "percent_covered": 97.25},
}

class EnvIsolated(unittest.TestCase):
    """Clear the runner's run id and attempt before every test.

    A re-run of the workflow exports GITHUB_RUN_ATTEMPT=2 to every test, and the
    recorder appends it to whatever run id it is given - so a test that names its
    own run id recorded "51940000000.2" and failed on a second attempt and nowhere
    else. One of five such tests found by searching the estate, not a one-off.
    """

    def setUp(self):
        self._ambient = {}
        for key in ("GITHUB_RUN_ID", "GITHUB_RUN_ATTEMPT"):
            self._ambient[key] = os.environ.pop(key, None)
        self.addCleanup(self._restore_ambient)

    def _restore_ambient(self):
        for key, value in self._ambient.items():
            if value is None:
                os.environ.pop(key, None)
            else:
                os.environ[key] = value


class CoverageJson(EnvIsolated):
    def test_totals(self):
        c = cpt.parse_coverage_json(COVERAGE_JSON)
        self.assertEqual(c["statements_covered"], 389)
        self.assertEqual(c["statements_total"], 400)
        self.assertEqual(c["statements"], 97.25)
        self.assertEqual(c["lines"], 97.25)
        self.assertEqual(c["lines_total"], 400)
        self.assertEqual(c["branches"], 90.0)
        self.assertEqual(c["branches_covered"], 18)
        self.assertEqual(c["branches_total"], 20)
        self.assertIsNone(c["functions"])

    def test_no_branches_means_no_figure(self):
        doc = {"totals": {"covered_lines": 5, "num_statements": 5, "num_branches": 0,
                          "covered_branches": 0}}
        c = cpt.parse_coverage_json(doc)
        self.assertEqual(c["lines"], 100.0)
        self.assertIsNone(c.get("branches"))

    def test_empty_document_records_nothing(self):
        c = cpt.parse_coverage_json({})
        self.assertTrue(all(v is None for v in c.values()))

    def test_partial_totals_are_ignored(self):
        c = cpt.parse_coverage_json({"totals": {"num_statements": 10}})
        self.assertIsNone(c.get("lines"))
        self.assertIsNone(c.get("statements_covered"))

class OtherFormats(EnvIsolated):
    def test_jacoco_counters(self):
        xml = ('<report><counter type="LINE" missed="1" covered="9"/>'
               '<counter type="BRANCH" missed="0" covered="4"/>'
               '<counter type="INSTRUCTION" missed="2" covered="18"/>'
               '<counter type="METHOD" missed="0" covered="3"/></report>')
        c = cpt.parse_jacoco(xml)
        self.assertEqual((c["lines"], c["lines_covered"], c["lines_total"]), (90.0, 9, 10))
        self.assertEqual(c["branches"], 100.0)
        self.assertEqual(c["functions"], 100.0)

    def test_lcov(self):
        text = "TN:\nSF:a.js\nLF:10\nLH:8\nBRF:4\nBRH:2\nFNF:2\nFNH:1\nend_of_record\n"
        c = cpt.parse_lcov(text)
        self.assertEqual((c["lines"], c["branches"], c["functions"]), (80.0, 50.0, 50.0))

    def test_istanbul_summary(self):
        doc = {"total": {"lines": {"covered": 5, "total": 10},
                         "statements": {"covered": 5, "total": 10},
                         "branches": {"covered": 1, "total": 2},
                         "functions": {"covered": 2, "total": 2}}}
        c = cpt.parse_istanbul(doc)
        self.assertEqual((c["lines"], c["branches"], c["functions"]), (50.0, 50.0, 100.0))

class History(EnvIsolated):
    def setUp(self):
        super().setUp()
        self.dir = tempfile.mkdtemp()
        self.history = os.path.join(self.dir, "coverage-history.json")

    def test_one_point_per_run(self):
        doc = cpt.load(self.history)
        point = {"run_id": "1", "run_at": "2026-12-26T00:00:00Z", "lines": 100.0}
        self.assertTrue(cpt.append(doc, dict(point)))
        self.assertFalse(cpt.append(doc, dict(point)))
        self.assertEqual(len(doc["points"]), 1)

    def test_points_are_ordered_by_time(self):
        doc = cpt.load(self.history)
        cpt.append(doc, {"run_id": "b", "run_at": "2026-12-26T02:00:00Z"})
        cpt.append(doc, {"run_id": "a", "run_at": "2026-12-26T01:00:00Z"})
        self.assertEqual([p["run_id"] for p in doc["points"]], ["a", "b"])

    def test_main_records_and_is_idempotent(self):
        report = os.path.join(self.dir, "coverage.json")
        json.dump(COVERAGE_JSON, open(report, "w"))
        argv = ["--coverage-json", report, "--history", self.history,
                "--run-id", "51940000000", "--now", "2026-12-26T12:00:00Z"]
        self.assertEqual(cpt.main(argv), 0)
        self.assertEqual(cpt.main(argv), 0)
        doc = json.load(open(self.history))
        self.assertEqual(len(doc["points"]), 1)
        self.assertEqual(doc["points"][0]["lines"], 97.25)
        self.assertEqual(doc["points"][0]["run_id"], "51940000000")

    def test_main_refuses_without_a_report(self):
        self.assertEqual(cpt.main(["--history", self.history, "--run-id", "1"]), 2)

    def test_main_refuses_without_a_run_id(self):
        report = os.path.join(self.dir, "coverage.json")
        json.dump(COVERAGE_JSON, open(report, "w"))
        old = os.environ.pop("GITHUB_RUN_ID", None)
        try:
            self.assertEqual(cpt.main(["--coverage-json", report, "--history", self.history]), 2)
        finally:
            if old is not None: os.environ["GITHUB_RUN_ID"] = old

    def test_main_refuses_an_empty_report(self):
        report = os.path.join(self.dir, "coverage.json")
        json.dump({"totals": {}}, open(report, "w"))
        self.assertEqual(cpt.main(["--coverage-json", report, "--history", self.history,
                                   "--run-id", "7"]), 1)

if __name__ == "__main__":
    unittest.main()

class MainPaths(EnvIsolated):
    def setUp(self):
        super().setUp()
        self.dir = tempfile.mkdtemp()
        self.history = os.path.join(self.dir, "coverage-history.json")

    def test_jacoco_path(self):
        xml = os.path.join(self.dir, "jacoco.xml")
        open(xml, "w").write('<report><counter type="LINE" missed="1" covered="9"/>'
                             '<counter type="CLASS" missed="0" covered="1"/></report>')
        self.assertEqual(cpt.main(["--jacoco", xml, "--history", self.history,
                                   "--run-id", "j1"]), 0)
        self.assertEqual(json.load(open(self.history))["points"][0]["lines"], 90.0)

    def test_lcov_path(self):
        f = os.path.join(self.dir, "lcov.info")
        open(f, "w").write("LF:4\nLH:4\n")
        self.assertEqual(cpt.main(["--lcov", f, "--history", self.history, "--run-id", "l1"]), 0)
        self.assertEqual(json.load(open(self.history))["points"][0]["lines"], 100.0)

    def test_istanbul_path(self):
        f = os.path.join(self.dir, "summary.json")
        json.dump({"total": {"lines": {"covered": 1, "total": 4}}}, open(f, "w"))
        self.assertEqual(cpt.main(["--istanbul", f, "--history", self.history,
                                   "--run-id", "i1"]), 0)
        self.assertEqual(json.load(open(self.history))["points"][0]["lines"], 25.0)

    def test_a_rerun_gets_its_own_point(self):
        report = os.path.join(self.dir, "coverage.json")
        json.dump(COVERAGE_JSON, open(report, "w"))
        os.environ["GITHUB_RUN_ATTEMPT"] = "2"
        try:
            cpt.main(["--coverage-json", report, "--history", self.history, "--run-id", "42"])
        finally:
            os.environ.pop("GITHUB_RUN_ATTEMPT", None)
        self.assertEqual(json.load(open(self.history))["points"][0]["run_id"], "42.2")

    def test_the_script_runs_from_a_shell(self):
        import runpy
        report = os.path.join(self.dir, "coverage.json")
        json.dump(COVERAGE_JSON, open(report, "w"))
        argv = sys.argv
        sys.argv = ["coverage_point.py", "--coverage-json", report,
                    "--history", self.history, "--run-id", "s1"]
        try:
            with self.assertRaises(SystemExit) as caught:
                runpy.run_path(os.path.join(os.path.dirname(os.path.abspath(__file__)), "coverage_point.py"),
                               run_name="__main__")
            self.assertEqual(caught.exception.code, 0)
        finally:
            sys.argv = argv
        self.assertEqual(len(json.load(open(self.history))["points"]), 1)
