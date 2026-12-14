import React from 'react';
import { X } from 'lucide-react';

export function PrivacyPolicyModal({ onClose }) {
  return (
    <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-slate-900 rounded-2xl max-w-4xl w-full border border-blue-400/30 shadow-2xl my-8">
        <div className="p-6 border-b border-gray-700 flex justify-between items-center sticky top-0 bg-slate-900 z-10">
          <h2 className="text-3xl font-bold">Privacy Policy</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-white">
            <X className="w-6 h-6" />
          </button>
        </div>

        <div className="p-6 max-h-[70vh] overflow-y-auto">
          <div className="space-y-6 text-gray-300">
            <p className="text-sm text-gray-400">
              <strong>Last Updated:</strong> January 9, 2026
            </p>

            <div>
              <h3 className="text-lg font-bold text-white mb-2">1. Introduction</h3>
              <p>
                InnoVend LLC ("we," "our," or "us") respects your privacy and is committed to protecting your personal information. This Privacy Policy explains how we collect, use, disclose, and safeguard your information when you visit our website or use our services.
              </p>
            </div>

            <div>
              <h3 className="text-lg font-bold text-white mb-2">2. Information We Collect</h3>
              <p className="mb-3">We collect information that you provide directly to us, including:</p>
              <ul className="list-disc pl-6 space-y-2">
                <li><strong>Personal Information:</strong> Name, email address, phone number, business name, and business address</li>
                <li><strong>Account Information:</strong> Username, password (encrypted), and account preferences</li>
                <li><strong>Service Request Information:</strong> Details about your vending machine needs and preferences</li>
                <li><strong>Usage Information:</strong> How you interact with our website and services, and your approximate city and state based on your internet connection. We do not store your IP address.</li>
                <li><strong>Chat Messages:</strong> If you use the chat on our website, we save the conversation, the page you were on, and any contact details you share, so we can answer and follow up. The first replies come from an automated assistant.</li>
                <li><strong>Email Engagement:</strong> Our business outreach emails may include a link and a small image that tell us if the email was opened, if a link was clicked, and which pages of our site were visited from it. You can unsubscribe with the link in any of these emails.</li>
                <li><strong>Cookies and Tracking:</strong> We use cookies to enhance your browsing experience and analyze site traffic</li>
              </ul>
            </div>

            <div>
              <h3 className="text-lg font-bold text-white mb-2">3. How We Use Your Information</h3>
              <p className="mb-3">We use the information we collect to:</p>
              <ul className="list-disc pl-6 space-y-2">
                <li>Provide, maintain, and improve our vending machine services</li>
                <li>Process and fulfill service requests</li>
                <li>Communicate with you about services, updates, and promotional offers</li>
                <li>Respond to your inquiries and provide customer support</li>
                <li>Monitor and analyze usage patterns to improve our website</li>
                <li>Detect, prevent, and address technical issues or fraudulent activity</li>
                <li>Comply with legal obligations and enforce our terms</li>
              </ul>
            </div>

            <div>
              <h3 className="text-lg font-bold text-white mb-2">4. Information Sharing and Disclosure</h3>
              <p className="mb-3">We do not sell your personal information. We may share your information in the following circumstances:</p>
              <ul className="list-disc pl-6 space-y-2">
                <li><strong>Service Providers:</strong> Third-party vendors who assist in operating our website and providing services (e.g., email services, payment processors)</li>
                <li><strong>Business Partners:</strong> With vending machine suppliers or product vendors as necessary to fulfill your service requests</li>
                <li><strong>Legal Requirements:</strong> When required by law, court order, or government regulation</li>
                <li><strong>Business Transfers:</strong> In connection with any merger, sale of company assets, or acquisition</li>
                <li><strong>With Your Consent:</strong> Any other disclosure made with your explicit permission</li>
              </ul>
            </div>

            <div>
              <h3 className="text-lg font-bold text-white mb-2">5. Data Security</h3>
              <p>
                We implement appropriate technical and organizational measures to protect your personal information against unauthorized access, alteration, disclosure, or destruction. These measures include:
              </p>
              <ul className="list-disc pl-6 space-y-2 mt-2">
                <li>Encryption of sensitive data (passwords, personal information)</li>
                <li>Secure server infrastructure with Firebase</li>
                <li>Regular security assessments and updates</li>
                <li>Access controls limiting who can view your information</li>
                <li>Two-factor authentication for admin accounts</li>
              </ul>
              <p className="mt-3">
                However, no method of transmission over the Internet is 100% secure. While we strive to protect your information, we cannot guarantee absolute security.
              </p>
            </div>

            <div>
              <h3 className="text-lg font-bold text-white mb-2">6. Cookies and Tracking Technologies</h3>
              <p className="mb-3">We use cookies and similar tracking technologies to:</p>
              <ul className="list-disc pl-6 space-y-2">
                <li>Remember your preferences and settings</li>
                <li>Authenticate your account</li>
                <li>Analyze site traffic and usage patterns</li>
                <li>Protect against spam and abuse</li>
              </ul>
              <p className="mt-3">
                You can control cookie preferences through your browser settings. However, disabling cookies may limit your ability to use certain features of our website.
              </p>
            </div>

            <div>
              <h3 className="text-lg font-bold text-white mb-2">7. Your Rights and Choices</h3>
              <p className="mb-3">You have the following rights regarding your personal information:</p>
              <ul className="list-disc pl-6 space-y-2">
                <li><strong>Access:</strong> Request a copy of the personal information we hold about you</li>
                <li><strong>Correction:</strong> Request correction of inaccurate or incomplete information</li>
                <li><strong>Deletion:</strong> Request deletion of your personal information (subject to legal obligations)</li>
                <li><strong>Opt-Out:</strong> Unsubscribe from marketing communications at any time</li>
                <li><strong>Data Portability:</strong> Request transfer of your data to another service</li>
              </ul>
              <p className="mt-3">
                To exercise these rights, please contact us at <a href="mailto:hello@innovend.net" className="text-blue-400 hover:text-blue-300">hello@innovend.net</a>.
              </p>
            </div>

            <div>
              <h3 className="text-lg font-bold text-white mb-2">8. Children's Privacy</h3>
              <p>
                Our services are not directed to individuals under the age of 18. We do not knowingly collect personal information from children. If you believe we have inadvertently collected information from a child, please contact us immediately.
              </p>
            </div>

            <div>
              <h3 className="text-lg font-bold text-white mb-2">9. Third-Party Links</h3>
              <p>
                Our website may contain links to third-party websites. We are not responsible for the privacy practices or content of these external sites. We encourage you to review the privacy policies of any third-party sites you visit.
              </p>
            </div>

            <div>
              <h3 className="text-lg font-bold text-white mb-2">10. Data Retention</h3>
              <p>
                We retain your personal information for as long as necessary to fulfill the purposes outlined in this Privacy Policy, unless a longer retention period is required or permitted by law. When we no longer need your information, we will securely delete or anonymize it.
              </p>
            </div>

            <div>
              <h3 className="text-lg font-bold text-white mb-2">11. California Privacy Rights (CCPA)</h3>
              <p className="mb-3">
                If you are a California resident, you have additional rights under the California Consumer Privacy Act (CCPA):
              </p>
              <ul className="list-disc pl-6 space-y-2">
                <li>Right to know what personal information is collected, used, shared, or sold</li>
                <li>Right to delete personal information</li>
                <li>Right to opt-out of the sale of personal information (we do not sell your information)</li>
                <li>Right to non-discrimination for exercising your CCPA rights</li>
              </ul>
            </div>

            <div>
              <h3 className="text-lg font-bold text-white mb-2">12. European Privacy Rights (GDPR)</h3>
              <p>
                If you are located in the European Economic Area (EEA), you have rights under the General Data Protection Regulation (GDPR), including the right to access, rectify, erase, restrict processing, object to processing, and data portability. You also have the right to lodge a complaint with a supervisory authority.
              </p>
            </div>

            <div>
              <h3 className="text-lg font-bold text-white mb-2">13. Changes to This Privacy Policy</h3>
              <p>
                We may update this Privacy Policy from time to time to reflect changes in our practices or legal requirements. We will notify you of any material changes by posting the new Privacy Policy on this page and updating the "Last Updated" date. Your continued use of our services after changes constitutes acceptance of the updated policy.
              </p>
            </div>

            <div>
              <h3 className="text-lg font-bold text-white mb-2">14. Contact Us</h3>
              <p>
                If you have questions, concerns, or requests regarding this Privacy Policy or our privacy practices, please contact us:
              </p>
              <div className="mt-3 bg-slate-800 p-4 rounded-lg">
                <p><strong>InnoVend LLC</strong></p>
                <p>Email: <a href="mailto:hello@innovend.net" className="text-blue-400 hover:text-blue-300">hello@innovend.net</a></p>
                <p>Location: North Potomac, Maryland</p>
                <p>Service Area: Montgomery County, Maryland</p>
              </div>
            </div>

            <div className="mt-8 pt-6 border-t border-gray-700">
              <p className="text-sm text-gray-400">
                By using InnoVend's website and services, you acknowledge that you have read and understood this Privacy Policy and agree to its terms.
              </p>
            </div>
          </div>
        </div>

        <div className="p-6 border-t border-gray-700 flex-shrink-0">
          <button
            onClick={onClose}
            className="w-full py-3 bg-blue-500 hover:bg-blue-600 rounded-lg font-semibold transition"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
