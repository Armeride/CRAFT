import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { exactRevision } from "../packages/domain/src/model.js";
import { serializeYaml } from "../packages/project-fs/src/yaml.js";
import { loadProject } from "../packages/project-fs/src/project.js";

// Knowledge is authored separately from the Markdown import. Both scenes concern the same fact.
export async function prepareChapters(root: string) {
  const project = await loadProject(root);
  const baseline = project.baselines.get(project.project.default_baseline_id)?.value;
  if (!baseline) throw Error("Missing narrative baseline");
  const selected: Record<string, string> = { ent_abcde: "rev_abcde_a", ent_passage: "rev_passage_a" };
  const save = (path: string, data: object) => writeFile(join(root, path), serializeYaml(data));
  const ref = (id: string, entity: string, revision: string) => ({
    reference_id: "ref_" + id, relation: "related_to", propagation: "none", update_policy: "pinned",
    target: { entity_id: entity, revision_id: revision },
  });
  async function chapter(id: string, number: number, title: string, attitude: "believes" | "knows", perception: string) {
    const scene = ref(id, "ent_" + id, "rev_" + id);
    const scenePath = "entities/ent_" + id;
    const eventPath = "entities/ent_event_" + id;
    const sceneDir = scenePath + "/revisions/rev_" + id;
    const eventDir = eventPath + "/revisions/rev_event_" + id;
    await mkdir(join(root, sceneDir), { recursive: true });
    await mkdir(join(root, eventDir), { recursive: true });
    const tick = number * 10;
    const event = { entity_id: "ent_event_" + id, revision_id: "rev_event_" + id };
    selected[scene.target.entity_id] = scene.target.revision_id;
    selected[event.entity_id] = event.revision_id;
    await save(scenePath + "/entity.yaml", { id: scene.target.entity_id, kind: "narrative.scene" });
    await save(eventPath + "/entity.yaml", { id: event.entity_id, kind: "narrative.knowledge_event" });
    await save(sceneDir + "/meta.yaml", {
      ...exactRevision(project, "ent_scene", "rev_scene_a").meta, ...scene.target, title,
      extensions: { narrative: { start_tick: tick - 5, end_tick: tick } },
    });
    await writeFile(join(root, sceneDir, "content.md"), title + "\n" + perception);
    await save(eventDir + "/meta.yaml", {
      ...exactRevision(project, "ent_knowledge", "rev_knowledge_a").meta, ...event, title,
      extensions: { narrative: {
        attitude, record_role: "canon", world_tick: tick, event_order: 1,
        subject: ref("subject", "ent_abcde", "rev_abcde_a"),
        proposition: ref("fact", "ent_passage", "rev_passage_a"),
        effective_at: { boundary: "after", scene },
        evidence: { ...scene, reference_id: "ref_evidence", relation: "evidence", propagation: "advisory" },
      } },
    });
    await writeFile(join(root, eventDir, "content.md"), perception);
    return { id: "chapter_" + id, label: String(number) + "장",
      scenes: [{ ...scene, propagation: "blocking", relation: "depends_on", update_policy: "track_approved" }] };
  }
  const chapters = [
    await chapter("third", 3, "빈 주머니", "believes", "열쇠를 잃어버렸다."),
    await chapter("fifth", 5, "도둑의 자백", "knows", "붉은 장갑이 열쇠 도난의 단서였다."),
  ];
  const fact = exactRevision(project, "ent_passage", "rev_passage_a");
  await save(fact.path, { ...fact.meta, title: "열쇠 도난" });
  await writeFile(join(root, fact.bodyPath), "도둑이 열쇠를 훔쳤다.");
  await save("narrative/sequences/seq_main.yaml", { id: "seq_main", chapters });
  await save("baselines/" + baseline.id + ".yaml", { ...baseline, selected });
}
