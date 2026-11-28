import { Link } from 'react-router-dom';
import { ArrowRight, FileDown, ShieldCheck } from 'lucide-react';
import './certificate-showcase.css';

export default function CertificateShowcase() {
  return (
    <section id="verification-teaser" className="cert-showcase" aria-labelledby="cert-showcase-title">
      <div className="wrap cert-layout">
        <div className="cert-copy">
          <p className="kick">YOUR WORK. YOUR CREDENTIAL.</p>
          <h2 id="cert-showcase-title">Build something real.<br /><span>Have something to show.</span></h2>
          <p className="cert-intro">Turn completed work into a NOXIRA Certificate of Achievement, with a unique credential ID that can be checked through our verification portal.</p>
          <div className="cert-detail"><ShieldCheck size={20} aria-hidden="true" /><p><strong>A record people can check</strong><span>Share your issued credential ID so others can look up its authenticity and current registry status.</span></p></div>
          <div className="cert-detail"><ArrowRight size={20} aria-hidden="true" /><p><strong>Earned through the process</strong><span>Certificates are released after technical approval and manual payment verification, as explained in the internship journey.</span></p></div>
          <div className="cert-actions">
            <Link to="/apply" className="gb pri">Explore Internships <ArrowRight size={16} aria-hidden="true" /></Link>
            <Link to="/verify" className="gb">Verify Certificate <ShieldCheck size={16} aria-hidden="true" /></Link>
            <Link to="/offer-letter" className="gb">Download Offer Letter <FileDown size={16} aria-hidden="true" /></Link>
          </div>
          <p className="cert-action-note">Already shortlisted? Use your application details to find your offer letter.</p>
        </div>
        <figure className="cert-figure">
          <div className="cert-demo-frame">
            <span className="cert-demo-badge">DEMO · NOT ISSUED</span>
            <img src="/demo-certificate-john-doe.png" alt="Demo NOXIRA certificate for John Doe. Sample only, not an issued credential." loading="lazy" />
          </div>
          <figcaption><span className="cert-demo-dot" /> Demo certificate for a sample name. Not an issued credential; its QR and ID will not verify.</figcaption>
        </figure>
      </div>
    </section>
  );
}
