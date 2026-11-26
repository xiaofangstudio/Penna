import { PennaMark } from "./BrandMark";

export function Splash() {
  return (
    <div className="splash" data-phase="splash">
      <div className="splash-glow" />
      <div className="splash-center">
        <PennaMark size={86} />
        <div className="splash-word">Penna</div>
        <div className="splash-sub">文字处理 · Papyra 办公套件</div>
      </div>
      <div className="splash-track">
        <span />
      </div>
      <div className="splash-foot">小方工作室</div>
    </div>
  );
}
