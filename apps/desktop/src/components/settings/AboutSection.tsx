import { useLocale } from "../../shared/useLocale";
import { useBrandText } from "../../shared/useBrandText";
import { useAbout } from "../../shared/useAbout";
import { BRAND_NAMES } from "../../shared/brandStrings";
import focusnookIcon from "../../brand/focusnook-small.svg";

/**
 * About (brand rule about-content): icon, name, version, "by ProAnima",
 * copyright, links to the product page, privacy and the legal page, "Copy details".
 * Feedback sits under it in the same section (fb-entry).
 */
export function AboutSection() {
  const { t } = useLocale();
  const b = useBrandText();
  const about = useAbout();
  return (
    <section className="pa-section">
      <div className="pa-group">
        <div className="about-card">
          <img className="about-icon" src={focusnookIcon} alt="" width={56} height={56} />
          <div className="about-name">
            <span className="about-product">{BRAND_NAMES.product}</span>
            <span className="about-by">{BRAND_NAMES.endorsement}</span>
            <span className="about-version pa-mono">
              {about.version ? b("about.version", { version: about.version }) : "—"}
            </span>
          </div>
        </div>
        <div className="pa-row about-links">
          <button className="pa-btn pa-btn--ghost" type="button" onClick={about.openSite}>{b("about.site")}</button>
          <button className="pa-btn pa-btn--ghost" type="button" onClick={about.openPrivacy}>{b("about.privacy")}</button>
          <button className="pa-btn pa-btn--ghost" type="button" onClick={about.openLegal}>{b("about.legal")}</button>
          <button className="pa-btn pa-btn--secondary" type="button" onClick={() => void about.copyDetails()}>
            {b("about.copy")}
          </button>
        </div>
        {about.copyState !== "idle" && (
          <p className={`pa-row pa-help ${about.copyState === "failed" ? "pa-help--err" : ""}`} role="status">
            {t(about.copyState === "copied" ? "about.copied" : "about.copyFailed")}
          </p>
        )}
        <p className="pa-row about-copyright">{BRAND_NAMES.copyright(about.year)}</p>
      </div>
    </section>
  );
}
