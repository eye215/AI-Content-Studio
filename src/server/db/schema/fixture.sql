-- Synthetic data only. No real accounts, media, credentials, publications or metrics.
INSERT INTO studio.workspaces(id,name) VALUES
 ('11111111-1111-4111-8111-111111111111','Fixture workspace A'),
 ('22222222-2222-4222-8222-222222222222','Fixture workspace B');
INSERT INTO studio.memberships(workspace_id,user_id,role) VALUES
 ('11111111-1111-4111-8111-111111111111','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','admin'),
 ('22222222-2222-4222-8222-222222222222','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','admin');
INSERT INTO studio.channels(id,workspace_id,name) VALUES
 ('11111111-aaaa-4111-8111-111111111111','11111111-1111-4111-8111-111111111111','제품 발견 / fixture'),
 ('11111111-bbbb-4111-8111-111111111111','11111111-1111-4111-8111-111111111111','생활 과학 / fixture'),
 ('22222222-aaaa-4222-8222-222222222222','22222222-2222-4222-8222-222222222222','격리 테스트 / fixture');
INSERT INTO studio.channel_policies(workspace_id,channel_id,version,concept,audience,tone) VALUES
 ('11111111-1111-4111-8111-111111111111','11111111-aaaa-4111-8111-111111111111',1,'직접 촬영한 생활용품의 기능을 근거와 함께 소개','생활용품에 관심 있는 성인','담백한 큐레이션'),
 ('11111111-1111-4111-8111-111111111111','11111111-bbbb-4111-8111-111111111111',1,'허가된 실험 영상으로 생활 과학을 해설','과학 입문자','차분한 교육');
UPDATE studio.channels c SET active_policy_id=p.id FROM studio.channel_policies p WHERE c.id=p.channel_id;
