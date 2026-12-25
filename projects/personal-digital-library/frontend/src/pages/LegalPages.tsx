import { Link } from 'react-router-dom';
import { GlassCard } from '../components/Glass';

const policy = {
  operator: import.meta.env.VITE_PDL_OPERATOR_NAME?.trim() || 'Kryypton Technology',
  email: import.meta.env.VITE_PDL_PRIVACY_EMAIL?.trim() || '',
  address: import.meta.env.VITE_PDL_OPERATOR_ADDRESS?.trim() || '',
  hosting: import.meta.env.VITE_PDL_HOSTING_PROVIDER?.trim() || '',
  jurisdiction: import.meta.env.VITE_PDL_JURISDICTION?.trim() || '',
  effective: import.meta.env.VITE_PDL_POLICY_EFFECTIVE_DATE?.trim() || '',
  reviewed: import.meta.env.VITE_PDL_LEGAL_REVIEWED === 'true',
};
const approved =
  policy.reviewed && Object.entries(policy).every(([key, value]) => key === 'reviewed' || !!value);
function LegalHeader({ title }: { title: string }) {
  return (
    <>
      <h1>{title}</h1>
      {approved ? (
        <p className="muted">
          Effective {policy.effective} · {policy.operator}
        </p>
      ) : (
        <p className="login__error" role="note">
          <strong>Pre-launch draft.</strong> The operator’s details, retention rules and qualified
          legal review must be confirmed before public launch.
        </p>
      )}
    </>
  );
}
function Contact() {
  return (
    <>
      <h2>Contact</h2>
      {policy.operator && <p>{policy.operator}</p>}
      {policy.address && <p>{policy.address}</p>}
      {policy.email ? (
        <p>
          Contact <a href={'mailto:' + policy.email}>{policy.email}</a> for privacy, content-rights
          or support enquiries.
        </p>
      ) : (
        <p>The operator’s contact details will be provided before public launch.</p>
      )}
    </>
  );
}
export function PrivacyPage() {
  return (
    <main className="login" id="main">
      <GlassCard className="login__card login__card--wide">
        <LegalHeader title="Privacy Policy" />
        <p>
          This policy describes how Personal Digital Library (PDL) handles information when you
          browse, sign in, download and read books. You may use personal-document features as a
          guest.
        </p>
        <h2>Account information</h2>
        <p>
          When you sign in with Google, we receive your name, verified email address, profile
          picture URL (if supplied) and Google account identifier. We use them to create and
          identify your account, manage sessions and protect access. PDL does not receive your
          Google password.
        </p>
        <h2>Reading and service activity</h2>
        <p>
          For PDL catalogue books, your saved titles, reading progress, bookmarks, notes, highlights
          and reading sessions may be synchronised to the server so you can recover them and use
          another signed-in device. Activity such as registrations, recent presence and distinct
          book readers is used to operate the service and calculate aggregate dashboard and
          discovery statistics.
        </p>
        <p>
          We also keep security and administrative records, including session timestamps, role and
          suspension changes, publication decisions and technical error information. These records
          are used to maintain reliability, prevent abuse and investigate faults.
        </p>
        <h2>Personal files and offline data</h2>
        <p>
          Personally imported PDF, DOCX and text files and their reading records remain in
          browser-managed storage on that device; they are not uploaded as part of platform sync.
          Downloaded catalogue books are stored locally to permit offline reading. Browser storage
          may be cleared or evicted, so keep backups of personal content. Account-specific local
          libraries are separated. Signing out does not delete local files unless you select the
          removal option.
        </p>
        <h2>Cookies and device storage</h2>
        <p>
          PDL uses session and temporary sign-in cookies for authentication and security. IndexedDB
          and supported private file storage keep your local library, preferences, downloaded books
          and pending reading changes. The service worker stores the application shell for offline
          use; it does not cache private API responses.
        </p>
        <h2>Service providers and disclosures</h2>
        <p>
          Google supports sign-in.{' '}
          {policy.hosting
            ? `The service is hosted by ${policy.hosting}.`
            : 'Hosting and backup provider details will be confirmed before launch.'}{' '}
          Providers may process information as necessary to supply the service. The operator may
          disclose information where required by applicable obligations or to protect the service
          and its users.
        </p>
        <h2>Retention and data choices</h2>
        <p>
          Account information and synced reading records remain in service storage while needed to
          operate and recover the account. Session records expire; administrative and backup records
          may be retained for security and recovery purposes. Identifiable daily presence and
          book-engagement analytics are designed to be aggregated after 13 months using the
          scheduled maintenance job; private reading records remain available for synchronisation.
          Final account, audit, session and backup retention periods and request procedures must be
          confirmed in the reviewed policy.
        </p>
        <p>
          You can remove offline downloads, remove saved titles, edit or delete local annotations,
          sign out and choose whether to remove the local account library. For access, correction,
          objection or deletion enquiries, contact the operator. Permanent in-app account deletion
          is not currently available.
        </p>
        <h2>Security and changes</h2>
        <p>
          PDL uses access controls, session protections and integrity checks; no system can
          guarantee complete security. Avoid storing sensitive information in catalogue annotations
          unless you intend it to synchronise. Changes to this policy will be posted here with a
          revised effective date.
        </p>
        <Contact />
        <p>
          <Link to="/login">Back to sign in</Link> · <Link to="/terms">Terms of Use</Link>
        </p>
      </GlassCard>
    </main>
  );
}
export function TermsPage() {
  return (
    <main className="login" id="main">
      <GlassCard className="login__card login__card--wide">
        <LegalHeader title="Terms of Use" />
        <p>
          These terms cover access to Personal Digital Library (PDL), including guest features,
          accounts, the catalogue, offline copies and reading synchronisation.
        </p>
        <h2>Accounts and permitted use</h2>
        <p>
          Sign in using your own Google account. Keep your device and session secure. Do not
          impersonate another person, bypass access controls, upload malicious files, abuse the
          catalogue, or interfere with other readers or the service. The operator may restrict or
          suspend access in response to abuse, security concerns or rights issues.
        </p>
        <h2>Personal documents</h2>
        <p>
          You are responsible for having permission to import and read your documents. You retain
          your rights in personal documents and annotations. Personal document files are stored on
          your device; the service does not provide automatic cloud copies of those files in this
          release.
        </p>
        <h2>Catalogue books and rights</h2>
        <p>
          Catalogue titles are provided under the rights declaration or licence associated with each
          book. Unless the relevant licence permits otherwise, use downloaded copies for your own
          reading and do not redistribute, resell or circumvent access restrictions. Titles may be
          edited, withdrawn or taken down. If you believe a title infringes your rights, contact the
          operator with sufficient information to locate it and review your claim.
        </p>
        <h2>Offline copies, backups and updates</h2>
        <p>
          Offline copies are stored in browser-managed storage. Clearing site data, signing out with
          local removal or browser storage eviction can remove them. Reading records for catalogue
          books synchronise when a valid connection and session permit it. Removing a download does
          not remove its reading records. Keep a safe backup of personal files and records;
          catalogue PDFs must be downloaded again from PDL when available.
        </p>
        <h2>Service changes and support</h2>
        <p>
          Features and availability may change, including temporary interruption for maintenance or
          security. Report errors, rights concerns and account-access issues to the operator.
        </p>
        <h2>Legal provisions</h2>
        <p>
          {policy.jurisdiction ? `Proposed governing jurisdiction: ${policy.jurisdiction}. ` : ''}
          The final governing-law, dispute, consumer rights, liability and service-termination
          provisions must be confirmed by qualified legal counsel before public launch. Nothing in
          this draft is intended to waive rights that cannot lawfully be waived.
        </p>
        <Contact />
        <p>
          <Link to="/login">Back to sign in</Link> · <Link to="/privacy">Privacy Policy</Link>
        </p>
      </GlassCard>
    </main>
  );
}
