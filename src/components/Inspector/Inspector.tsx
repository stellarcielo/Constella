// 右側のインスペクタ(SPEC 6章)。選んでいるものに合わせて表示を切り替える。
// グループを選んでいれば、メンバーも選んでいるが、グループのインスペクタを出す(SPEC 7.5)。
// 何も選んでいないときは、トポロジ全体のタイトルと説明(meta)を編集でき、グループの一覧を出す。
// リンクだけを複数選んでいるときは、その一覧を出し、行から 1 本を選べる(まとめた線の中の 1 本など。SPEC 7.3)。

import { editCommands } from "../../commands";
import {
  bundleLinks,
  bundleProblem,
  type Device,
  findGroup,
  hasBundledLink,
  type Link,
  parseBridgeKey,
  parseVnetKey,
  resolveBridgeKey,
  unbundleLinks,
  updateMeta,
} from "../../core";
import { topologyStore, useTopology } from "../../store";
import { useIfNameFormatter } from "../ifNames";
import { useKeyBindings, withKey } from "../keyCommands";
import { BridgeInspector } from "./BridgeInspector";
import { DeviceInspector } from "./DeviceInspector";
import { CommitInput, CommitTextarea, Field } from "./fields";
import { GroupInspector } from "./GroupInspector";
import { TopologyGroupList } from "./GroupList";
import { LinkInspector } from "./LinkInspector";
import { LinkLookFields } from "./LinkLookFields";
import { NoteInspector } from "./NoteInspector";
import { VnetInspector } from "./VnetInspector";
import "./Inspector.css";

export function Inspector() {
  const topology = useTopology((s) => s.topology);
  const selection = useTopology((s) => s.selection);
  const devices = selection.devices
    .map((id) => topology.devices.get(id))
    .filter((d): d is Device => d !== undefined);
  const links = selection.links
    .map((id) => topology.links.find((l) => l.id === id))
    .filter((l): l is Link => l !== undefined);
  // デバイスでない ID はブリッジ・VNet の箱(SPEC 4.6)
  const bridges = selection.devices.flatMap((id) => {
    const parsed = resolveBridgeKey(topology, id) === id ? parseBridgeKey(id) : undefined;
    const host = parsed && topology.devices.get(parsed.host);
    const vnet = parseVnetKey(topology, id) !== undefined;
    return parsed && host ? [{ host, bridge: parsed.bridge, vnet }] : [];
  });

  // テキスト(SPEC 7.7)
  const notes = (selection.notes ?? []).flatMap(
    (uid) => topology.notes.find((n) => n.uid === uid) ?? [],
  );

  const group = selection.group === undefined ? undefined : findGroup(topology, selection.group);
  const only = (count: number) =>
    devices.length + bridges.length + links.length + notes.length === 1 && count === 1;

  let body;
  if (group) {
    body = <GroupInspector key={group.uid} group={group} />;
  } else if (only(notes.length)) {
    body = <NoteInspector key={notes[0].uid} note={notes[0]} />;
  } else if (only(bridges.length)) {
    const { host, bridge, vnet } = bridges[0];
    body = vnet ? (
      <VnetInspector key={`${host.uid}:${bridge}`} host={host} vnet={bridge} />
    ) : (
      <BridgeInspector key={`${host.uid}:${bridge}`} host={host} bridge={bridge} />
    );
  } else if (only(devices.length)) {
    // ID を変えても開いている IF などの状態が消えないよう、内部の識別子で区別する
    body = <DeviceInspector key={devices[0].uid} device={devices[0]} />;
  } else if (only(links.length)) {
    body = <LinkInspector key={links[0].id} link={links[0]} />;
  } else if (devices.length + bridges.length + links.length + notes.length > 1) {
    body = (
      <SelectionSummary
        devices={devices.length}
        bridges={bridges.length}
        links={links.length}
        notes={notes.length}
      />
    );
  } else {
    body = <TopologyInspector />;
  }
  return <div className="inspector">{body}</div>;
}

function SelectionSummary({
  devices,
  bridges,
  links,
  notes,
}: {
  devices: number;
  bridges: number;
  links: number;
  notes: number;
}) {
  const topology = useTopology((s) => s.topology);
  const catalog = useTopology((s) => s.catalog);
  const selected = useTopology((s) => s.selection.links);
  const show = useIfNameFormatter();
  const groupKey = useKeyBindings().group;
  const edit = topologyStore.getState().edit;
  const problem = bundleProblem(topology, selected);
  const linksOnly = devices + bridges === 0;
  const chosenLinks = topology.links.filter((l) => selected.includes(l.id));
  const picked = linksOnly ? chosenLinks : [];
  const endText = (link: Link, end: "a" | "b") => {
    const ep = link[end];
    return ep ? `${ep.device}:${show(ep.iface)}` : "?";
  };
  return (
    <>
      <header className="inspector-header">
        <div className="inspector-heading">
          <div className="inspector-title">複数選択</div>
          <div className="inspector-subtitle">
            デバイス {devices} 台、{bridges > 0 ? `ブリッジ ${bridges} 個、` : ""}リンク {links} 本
            {notes > 0 ? `、テキスト ${notes} 個` : ""}を選択中
          </div>
        </div>
      </header>
      <section className="inspector-actions">
        {devices > 0 && (
          <button
            type="button"
            className="inspector-button"
            title={withKey("選んだデバイスでグループを作る", groupKey)}
            onClick={() => editCommands.group()}
          >
            グループにする
          </button>
        )}
        {devices + bridges === 0 && links > 0 && (
          <button
            type="button"
            className="inspector-button"
            title={problem ?? "両端の機器に bond(LACP)を作り、選んだリンクを 1 本に束ねる"}
            disabled={problem !== undefined}
            onClick={() => edit((t) => bundleLinks(t, selected, catalog))}
          >
            リンクを束ねる
          </button>
        )}
        {devices + bridges === 0 && hasBundledLink(topology, selected) && (
          <button
            type="button"
            className="inspector-button"
            title="選んだリンクの IF を、両端の bond から外す"
            onClick={() => edit((t) => unbundleLinks(t, selected))}
          >
            束ねるのをやめる
          </button>
        )}
        <button
          type="button"
          className="inspector-button danger"
          onClick={() => topologyStore.getState().deleteSelection()}
        >
          選択したものを削除
        </button>
      </section>
      {/* 線の見た目(SPEC 4.3)は、選んだリンクすべてに付ける */}
      {chosenLinks.length > 0 && (
        <section className="inspector-section">
          <LinkLookFields links={chosenLinks} />
        </section>
      )}
      {picked.length > 0 && (
        <section className="inspector-section">
          <h3>選んでいるリンク</h3>
          <ul className="link-pick-list">
            {picked.map((link) => (
              <li key={link.id}>
                <button
                  type="button"
                  className="link-pick mono"
                  title="このリンクだけを選ぶ"
                  onClick={() =>
                    topologyStore.getState().setSelection({ devices: [], links: [link.id] })
                  }
                >
                  {endText(link, "a")} ↔ {endText(link, "b")}
                  {link.label && <span className="link-pick-label">{link.label}</span>}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function TopologyInspector() {
  const topology = useTopology((s) => s.topology);
  const issues = useTopology((s) => s.issues);
  const edit = topologyStore.getState().edit;
  const errors = issues.filter((i) => i.severity === "error").length;
  return (
    <>
      <header className="inspector-header">
        <div className="inspector-heading">
          <div className="inspector-title">{topology.meta.title || "(無題のトポロジ)"}</div>
          <div className="inspector-subtitle">デバイスかリンクを選ぶと、その内容を編集できます</div>
        </div>
      </header>
      <section className="inspector-section">
        <Field label="タイトル">
          <CommitInput
            label="トポロジのタイトル"
            value={topology.meta.title ?? ""}
            onCommit={(v) => edit((t) => updateMeta(t, { title: v }))}
          />
        </Field>
        <Field label="説明">
          <CommitTextarea
            label="トポロジの説明"
            value={topology.meta.description ?? ""}
            onCommit={(v) => edit((t) => updateMeta(t, { description: v }))}
          />
        </Field>
      </section>
      <section className="inspector-section">
        <dl className="inspector-stats">
          <dt>デバイス</dt>
          <dd>{topology.devices.size} 台</dd>
          <dt>リンク</dt>
          <dd>{topology.links.length} 本</dd>
          <dt>エラー</dt>
          <dd>{errors} 件</dd>
          <dt>警告</dt>
          <dd>{issues.length - errors} 件</dd>
        </dl>
      </section>
      <TopologyGroupList />
    </>
  );
}
