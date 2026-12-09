import { describe, expect, it } from "vitest";
import { createUiStore, DEFAULT_VIEW, type ViewStorage } from "./uiStore";

const gi00 = { endpoint: { device: "rt1", iface: "Gi0/0" }, type: "rj45" as const };
const eth0 = { endpoint: { device: "srv1", iface: "eth0" }, type: "rj45" as const };

function connecting() {
  const store = createUiStore();
  store.getState().setMode("connect");
  return store;
}

describe("uiStore: 接続モード", () => {
  it("最初は選択モード", () => {
    const s = createUiStore().getState();
    expect(s.mode).toBe("select");
    expect(s.connect).toEqual({ stage: "idle" });
  });

  it("選択モードではデバイスをクリックしても何も起きない", () => {
    const store = createUiStore();
    store.getState().clickDevice("rt1");
    expect(store.getState().connect).toEqual({ stage: "idle" });
  });

  it("A を選ぶ → B を選ぶ → リンクの両端を返して最初に戻る(Q2: 接続モードのまま)", () => {
    const store = connecting();
    const s = () => store.getState();
    s().clickDevice("rt1");
    expect(s().connect).toEqual({ stage: "pickA", device: "rt1" });
    expect(s().choosePort(gi00)).toBeUndefined();
    expect(s().connect).toEqual({ stage: "awaitB", a: gi00 });
    s().clickDevice("srv1");
    expect(s().connect).toEqual({ stage: "pickB", a: gi00, device: "srv1" });
    expect(s().choosePort(eth0)).toEqual({ a: gi00.endpoint, b: eth0.endpoint });
    expect(s().connect).toEqual({ stage: "idle" });
    expect(s().mode).toBe("connect");
  });

  it("ポートを選ぶ前に別のデバイスをクリックすると、そちらに切り替える", () => {
    const store = connecting();
    store.getState().clickDevice("rt1");
    store.getState().clickDevice("rt2");
    expect(store.getState().connect).toEqual({ stage: "pickA", device: "rt2" });
    store.getState().choosePort(gi00);
    store.getState().clickDevice("srv1");
    store.getState().clickDevice("srv2");
    expect(store.getState().connect).toEqual({ stage: "pickB", a: gi00, device: "srv2" });
  });

  it("Esc は作りかけの接続を取りやめ、もう一度押すと選択モードに戻る(Q3)", () => {
    const store = connecting();
    store.getState().clickDevice("rt1");
    store.getState().choosePort(gi00);
    store.getState().escape();
    expect(store.getState().connect).toEqual({ stage: "idle" });
    expect(store.getState().mode).toBe("connect");
    store.getState().escape();
    expect(store.getState().mode).toBe("select");
  });

  it("空いている所をクリックすると作りかけの接続を取りやめる(Q4)", () => {
    const store = connecting();
    store.getState().clickDevice("rt1");
    store.getState().choosePort(gi00);
    store.getState().clickPane();
    expect(store.getState().connect).toEqual({ stage: "idle" });
    expect(store.getState().mode).toBe("connect");
  });

  it("モードを切り替えると作りかけの接続は消える", () => {
    const store = connecting();
    store.getState().clickDevice("rt1");
    store.getState().toggleConnectMode();
    expect(store.getState().mode).toBe("select");
    expect(store.getState().connect).toEqual({ stage: "idle" });
  });
});

describe("uiStore: 右クリックのメニュー(SPEC 7.6)", () => {
  it("開く・閉じる", () => {
    const store = createUiStore();
    store.getState().openContextMenu({ x: 10, y: 20, target: { kind: "nodes" } });
    expect(store.getState().contextMenu).toEqual({ x: 10, y: 20, target: { kind: "nodes" } });
    store.getState().closeContextMenu();
    expect(store.getState().contextMenu).toBeUndefined();
  });

  it("「接続を始める」は、接続モードにしてそのデバイスのポートを選ぶところから", () => {
    const store = createUiStore();
    store.getState().startConnect("rt1");
    expect(store.getState().mode).toBe("connect");
    expect(store.getState().connect).toEqual({ stage: "pickA", device: "rt1" });
  });
});

describe("uiStore: 表示オプション", () => {
  function memoryStorage(initial?: string): ViewStorage & { data: Map<string, string> } {
    const data = new Map<string, string>(initial ? [["constella.view", initial]] : []);
    return {
      data,
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value) => void data.set(key, value),
    };
  }

  it("既定は IF 名ラベルを短い形で表示", () => {
    expect(createUiStore().getState().view).toEqual(DEFAULT_VIEW);
    expect(DEFAULT_VIEW).toEqual({
      showIfLabels: true,
      longIfNames: false,
      showYaml: true,
      showGroups: true,
      showTransceiver: true,
      showIp: true,
      showVlan: true,
      groupKinds: ["site", "rack", "vlan", "subnet", "as"],
      showGuests: true,
      mergeLinks: false,
      showLinkIds: false,
      snapToGrid: false,
    });
  });

  it("変更すると保存し、次に作ったときに読み込む(Q4)", () => {
    const storage = memoryStorage();
    createUiStore(storage)
      .getState()
      .setView({ longIfNames: true, showGroups: false, showIp: false });
    const saved = {
      showIfLabels: true,
      longIfNames: true,
      showYaml: true,
      showGroups: false,
      showTransceiver: true,
      showIp: false,
      showVlan: true,
      groupKinds: ["site", "rack", "vlan", "subnet", "as"],
      showGuests: true,
      mergeLinks: false,
      showLinkIds: false,
      snapToGrid: false,
    };
    expect(JSON.parse(storage.data.get("constella.view") ?? "")).toEqual(saved);
    expect(createUiStore(storage).getState().view).toEqual(saved);
  });

  it("ゲストの表示を覚えておく。前の版で保存した設定には無いので、既定(表示する)にする", () => {
    expect(createUiStore(memoryStorage('{"showGuests":false}')).getState().view.showGuests).toBe(
      false,
    );
    expect(createUiStore(memoryStorage('{"showIp":false}')).getState().view.showGuests).toBe(true);
  });

  it("トランシーバの表示を覚えておく。前の版で保存した設定には無いので、既定(表示する)にする", () => {
    const hidden = createUiStore(memoryStorage('{"showTransceiver":false}')).getState().view;
    expect(hidden.showTransceiver).toBe(false);
    const old = createUiStore(memoryStorage('{"showIp":false}')).getState().view;
    expect(old.showTransceiver).toBe(true);
  });

  it("グリッドへのスナップを覚えておく。前の版で保存した設定には無いので、既定(切る)にする", () => {
    expect(createUiStore(memoryStorage('{"snapToGrid":true}')).getState().view.snapToGrid).toBe(
      true,
    );
    expect(createUiStore(memoryStorage('{"showIp":false}')).getState().view.snapToGrid).toBe(false);
  });

  it("線のまとめ表示を覚えておく。前の版で保存した設定には無いので、既定(まとめない)にする", () => {
    expect(createUiStore(memoryStorage('{"mergeLinks":true}')).getState().view.mergeLinks).toBe(
      true,
    );
    expect(createUiStore(memoryStorage('{"showIp":false}')).getState().view.mergeLinks).toBe(false);
  });

  it("リンクID の表示を覚えておく。前の版で保存した設定には無いので、既定(出さない)にする", () => {
    expect(createUiStore(memoryStorage('{"showLinkIds":true}')).getState().view.showLinkIds).toBe(
      true,
    );
    expect(createUiStore(memoryStorage('{"showIp":false}')).getState().view.showLinkIds).toBe(
      false,
    );
  });

  it("枠の種類は、知っている種類だけを読み込む", () => {
    const view = createUiStore(memoryStorage('{"groupKinds":["vlan","floor",3]}')).getState().view;
    expect(view.groupKinds).toEqual(["vlan"]);
    expect(
      createUiStore(memoryStorage('{"groupKinds":"vlan"}')).getState().view.groupKinds,
    ).toEqual(DEFAULT_VIEW.groupKinds);
  });

  it("表示レイヤーを選ぶと、表示オプションをまとめて設定し、長い名前などはそのまま(フェーズ3-3)", () => {
    const store = createUiStore();
    store.getState().setView({ longIfNames: true, showYaml: false, mergeLinks: true });
    store.getState().setLayer("l2");
    expect(store.getState().view).toEqual({
      showIfLabels: true,
      longIfNames: true,
      showYaml: false,
      showGroups: true,
      showTransceiver: false,
      showIp: false,
      showVlan: true,
      groupKinds: ["vlan"],
      showGuests: true,
      mergeLinks: true,
      showLinkIds: false,
      snapToGrid: false,
    });
  });

  it("保存された内容が壊れていたら既定値を使う", () => {
    expect(createUiStore(memoryStorage("{oops")).getState().view).toEqual(DEFAULT_VIEW);
    expect(createUiStore(memoryStorage('{"showIfLabels":"yes"}')).getState().view).toEqual(
      DEFAULT_VIEW,
    );
  });
});

describe("uiStore: ブリッジへの接続(フェーズ4-2)", () => {
  const bridge = { device: "pve1", iface: "vmbr0" };
  const net0 = { endpoint: { device: "vm1", iface: "net0" } };

  it("A のポートを選んだあとブリッジをクリックすると、そのブリッジにつなぐ", () => {
    const store = createUiStore();
    const s = () => store.getState();
    s().setMode("connect");
    s().clickDevice("vm1");
    s().choosePort(net0);
    expect(s().clickBridge(bridge)).toEqual({ a: net0.endpoint, b: bridge });
    expect(s().connect).toEqual({ stage: "idle" });
  });

  it("最初にブリッジをクリックすると、ポートを選ばずにブリッジを A にする", () => {
    const store = createUiStore();
    const s = () => store.getState();
    s().setMode("connect");
    expect(s().clickBridge(bridge)).toBeUndefined();
    expect(s().connect).toEqual({ stage: "awaitB", a: { endpoint: bridge } });
    s().clickDevice("vm1");
    expect(s().choosePort(net0)).toEqual({ a: bridge, b: net0.endpoint });
  });

  it("選択モードでは何もしない", () => {
    const store = createUiStore();
    expect(store.getState().clickBridge(bridge)).toBeUndefined();
    expect(store.getState().connect).toEqual({ stage: "idle" });
  });
});

describe("uiStore: 問題パネルと変更の一覧(SPEC 7.8)", () => {
  it("同じ場所に出すので、片方を開くともう片方を閉じる。閉じるときは、もう片方に触れない", () => {
    const ui = createUiStore();
    ui.getState().setChangesOpen(true);
    expect(ui.getState()).toMatchObject({ changesOpen: true, problemsOpen: false });
    ui.getState().setProblemsOpen(true);
    expect(ui.getState()).toMatchObject({ changesOpen: false, problemsOpen: true });
    ui.getState().setChangesOpen(true);
    expect(ui.getState()).toMatchObject({ changesOpen: true, problemsOpen: false });
    ui.getState().setProblemsOpen(false);
    expect(ui.getState()).toMatchObject({ changesOpen: true, problemsOpen: false });
    ui.getState().setChangesOpen(false);
    expect(ui.getState()).toMatchObject({ changesOpen: false, problemsOpen: false });
  });
});

describe("uiStore: ゴーストの目立たせ(SPEC 7.8)", () => {
  it("目立たせるたびに番号を進め(点滅をやり直すため)、消すと無くなる", () => {
    const ui = createUiStore();
    ui.getState().focusGhost("old1");
    const first = ui.getState().ghostFocus;
    ui.getState().focusGhost("old1");
    expect(ui.getState().ghostFocus).toEqual({ key: "old1", id: (first?.id ?? 0) + 1 });
    ui.getState().clearGhostFocus();
    expect(ui.getState().ghostFocus).toBeUndefined();
  });
});
