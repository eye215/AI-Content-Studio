import unittest
from revenue_engine import connect,enqueue,run_one,dashboard
class EngineTests(unittest.TestCase):
    def setUp(self):
        self.db=connect(":memory:")
        self.payload={"rights":{"commercial":True,"edit":True,"redistribution":True,"evidence":"fixture"}}
    def tearDown(self):
        self.db.close()
    def add(self,p):
        return enqueue(self.db,"test","2026-12-06",p)
    def test_duplicate(self):
        self.assertEqual(self.add(self.payload),self.add(self.payload))
        self.assertEqual(dashboard(self.db)["jobs"],{"queued":1})
    def test_rights(self):
        self.add({})
        self.assertEqual(run_one(self.db)["error"],"rights_unverified")
    def test_budget(self):
        self.add(dict(self.payload,estimated_cost_krw=1))
        self.assertEqual(run_one(self.db)["error"],"budget_exceeded")
    def test_live_block(self):
        self.add(dict(self.payload,live_publish=True))
        self.assertEqual(run_one(self.db)["error"],"live_adapter_not_configured")
    def test_dry_run(self):
        self.add(self.payload)
        self.assertIsNone(run_one(self.db,paused=True))
        self.assertEqual(run_one(self.db)["state"],"dry_run_ready")
        self.assertIsNone(run_one(self.db))
        self.assertEqual(dashboard(self.db)["recorded_cost_krw"],0)
if __name__=="__main__":
    unittest.main()
