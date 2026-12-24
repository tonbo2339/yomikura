// ---- ⋮ メニューに表示する項目 (上部バー → メニューに表示する項目) ----
// 項目の名前・見出し・初期値は Kotlin の MenuItems だけに書いてあり、NHStore.menuItems() で読む ([{key, label, group, default, on}])。
// 選んだ値は settings.menuItems = {key: true / false}
function paintMenuItems() {
  let items = [];
  try { items = JSON.parse(NHStore.menuItems()); } catch (e) { items = []; }
  const box = $('menuItemList');
  box.textContent = '';
  let group = null, g = null;
  items.forEach((it) => {
    // 見出し (グループ) が変わったところで、新しいグループを作る
    if (it.group !== group) {
      group = it.group;
      g = addGroup(box, group);
    }
    // ほかの設定と同じく S を通して書く (保存データへ直接書くと、あとで別の設定を変えたときに S で上書きされて消える)
    g.append(switchRow(it.label, it.on, (on) => { S.menuItems = Object.assign({}, S.menuItems, { [it.key]: on }); commit(); }));
  });
}
ON_SHOW.menu = paintMenuItems; // 開いたとき、いまの設定で並べ直す
