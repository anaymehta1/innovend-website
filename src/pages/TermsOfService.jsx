import React from 'react';
import { X } from 'lucide-react';

export function TermsOfServiceModal({ onClose }) {
  return (
    <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-slate-900 rounded-2xl max-w-4xl w-full border border-blue-400/30 shadow-2xl my-8">
        <div className="p-6 border-b border-gray-700 flex justify-between items-center sticky top-0 bg-slate-900 z-10">
          <h2 className="text-3xl font-bold">Terms of Service</h2>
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
              <h3 className="text-lg font-bold text-white mb-2">1. Acceptance of Terms</h3>
              <p>
                Welcome to InnoVend LLC. By accessing or using our website and services, you agree to be bound by these Terms of Service ("Terms"). If you do not agree to these Terms, please do not use our services. We reserve the right to modify these Terms at any time, and your continued use constitutes acceptance of any changes.
              </p>
            </div>

            <div>
              <h3 className="text-lg font-bold text-white mb-2">2. Description of Services</h3>
              <p className="mb-3">
                InnoVend LLC provides vending machine placement and management services to businesses in Montgomery County, Maryland. Our services include:
              </p>
              <ul className="list-disc pl-6 space-y-2">
                <li>Free vending machine placement at qualified business locations</li>
                <li>Machine installation, maintenance, and restocking</li>
                <li>Product selection and inventory management</li>
                <li>Online account management and reporting</li>
                <li>Customer support and service requests</li>
              </ul>
            </div>

            <div>
              <h3 className="text-lg font-bold text-white mb-2">3. Eligibility and Service Requirements</h3>
              <p className="mb-3">To qualify for our services, you must:</p>
              <ul className="list-disc pl-6 space-y-2">
                <li>Operate a legitimate business in Montgomery County, Maryland or surrounding areas</li>
                <li>Be at least 18 years of age and legally capable of entering into contracts</li>
                <li>Provide a suitable location with adequate space, power, and WiFi</li>
                <li>Have authorization to make decisions regarding equipment placement</li>
                <li>Maintain a safe and accessible environment for machine servicing</li>
              </ul>
              <p className="mt-3">
                We reserve the right to accept or decline any service request at our sole discretion.
              </p>
            </div>

            <div>
              <h3 className="text-lg font-bold text-white mb-2">4. Free Service Model</h3>
              <p>
                Our vending machines are provided at no cost to qualified business partners. This means:
              </p>
              <ul className="list-disc pl-6 space-y-2 mt-2">
                <li><strong>No upfront fees:</strong> We do not charge for machine placement, installation, or equipment</li>
                <li><strong>No monthly fees:</strong> There are no recurring charges for our services</li>
                <li><strong>Your responsibilities:</strong> You provide power and WiFi; we handle everything else</li>
                <li><strong>Revenue model:</strong> InnoVend retains all vending sales revenue</li>
                <li><strong>Optional commissions:</strong> Commission arrangements may be offered to select partners</li>
              </ul>
            </div>

            <div>
              <h3 className="text-lg font-bold text-white mb-2">5. Account Registration and Security</h3>
              <p className="mb-3">When you create an account with us:</p>
              <ul className="list-disc pl-6 space-y-2">
                <li>You must provide accurate, current, and complete information</li>
                <li>You are responsible for maintaining the confidentiality of your account credentials</li>
                <li>You are responsible for all activities that occur under your account</li>
                <li>You must notify us immediately of any unauthorized use or security breach</li>
                <li>We reserve the right to terminate accounts that violate these Terms</li>
              </ul>
            </div>

            <div>
              <h3 className="text-lg font-bold text-white mb-2">6. Machine Placement and Installation</h3>
              <p className="mb-3">Regarding vending machine placement:</p>
              <ul className="list-disc pl-6 space-y-2">
                <li><strong>Location approval:</strong> Final placement location must be mutually agreed upon</li>
                <li><strong>Installation:</strong> We will coordinate installation at a mutually convenient time</li>
                <li><strong>Machine ownership:</strong> All machines remain the property of InnoVend LLC</li>
                <li><strong>Relocation:</strong> Machines may be relocated within your premises if necessary</li>
                <li><strong>Removal:</strong> We reserve the right to remove machines that don't meet performance standards</li>
              </ul>
            </div>

            <div>
              <h3 className="text-lg font-bold text-white mb-2">7. Maintenance and Restocking</h3>
              <p>
                InnoVend is responsible for all machine maintenance and product restocking. We will:
              </p>
              <ul className="list-disc pl-6 space-y-2 mt-2">
                <li>Restock products on a regular schedule based on usage</li>
                <li>Clean and sanitize machines during each service visit</li>
                <li>Perform preventive maintenance and repairs as needed</li>
                <li>Respond to service requests within a reasonable timeframe</li>
                <li>Replace malfunctioning machines if repairs are not feasible</li>
              </ul>
            </div>

            <div>
              <h3 className="text-lg font-bold text-white mb-2">8. Your Responsibilities</h3>
              <p className="mb-3">As a business partner, you agree to:</p>
              <ul className="list-disc pl-6 space-y-2">
                <li>Provide continuous power and WiFi connectivity for the machine</li>
                <li>Maintain a safe, clean, and accessible location for the machine</li>
                <li>Not tamper with, damage, or modify the machine in any way</li>
                <li>Report any damage, vandalism, or technical issues promptly</li>
                <li>Allow InnoVend personnel access for servicing during business hours</li>
                <li>Not relocate the machine without prior approval</li>
                <li>Notify us if you plan to relocate your business or terminate services</li>
              </ul>
            </div>

            <div>
              <h3 className="text-lg font-bold text-white mb-2">9. Service Termination</h3>
              <p className="mb-3">Either party may terminate services with written notice:</p>
              <ul className="list-disc pl-6 space-y-2">
                <li><strong>Your termination:</strong> Provide 30 days' written notice to hello@innovend.net</li>
                <li><strong>Our termination:</strong> We may terminate with 30 days' notice or immediately for cause</li>
                <li><strong>Causes for immediate termination:</strong> Violation of Terms, machine damage, safety concerns, or location closure</li>
                <li><strong>Machine removal:</strong> We will remove the machine within 14 days of termination</li>
                <li><strong>No penalties:</strong> Neither party owes termination fees</li>
              </ul>
            </div>

            <div>
              <h3 className="text-lg font-bold text-white mb-2">10. Intellectual Property</h3>
              <p>
                All content on our website, including text, graphics, logos, images, and software, is the property of InnoVend LLC or its licensors and is protected by copyright, trademark, and other intellectual property laws. You may not use, reproduce, or distribute any content without our express written permission.
              </p>
            </div>

            <div>
              <h3 className="text-lg font-bold text-white mb-2">11. Limitation of Liability</h3>
              <p className="mb-3">
                To the fullest extent permitted by law:
              </p>
              <ul className="list-disc pl-6 space-y-2">
                <li>InnoVend LLC is not liable for any indirect, incidental, or consequential damages</li>
                <li>We are not responsible for lost profits, data, or business opportunities</li>
                <li>Our total liability shall not exceed $500 or the amount of commissions paid to you in the last 12 months, whichever is greater</li>
                <li>We are not liable for machine downtime, product shortages, or service delays beyond our control</li>
                <li>This limitation applies regardless of the form of action (contract, tort, negligence, etc.)</li>
              </ul>
            </div>

            <div>
              <h3 className="text-lg font-bold text-white mb-2">12. Indemnification</h3>
              <p>
                You agree to indemnify and hold harmless InnoVend LLC, its officers, employees, and agents from any claims, damages, losses, or expenses (including reasonable attorneys' fees) arising from:
              </p>
              <ul className="list-disc pl-6 space-y-2 mt-2">
                <li>Your violation of these Terms</li>
                <li>Your negligence or willful misconduct</li>
                <li>Third-party claims related to the machine placement at your location</li>
                <li>Any damage to the machine caused by you or your employees/customers</li>
              </ul>
            </div>

            <div>
              <h3 className="text-lg font-bold text-white mb-2">13. Warranties and Disclaimers</h3>
              <p>
                <strong>LIMITED WARRANTY:</strong> We warrant that our machines will be in good working condition at the time of installation.
              </p>
              <p className="mt-3">
                <strong>DISCLAIMERS:</strong> EXCEPT AS EXPRESSLY STATED ABOVE, OUR SERVICES ARE PROVIDED "AS IS" WITHOUT WARRANTIES OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE, OR NON-INFRINGEMENT. WE DO NOT GUARANTEE UNINTERRUPTED SERVICE, ERROR-FREE OPERATION, OR SPECIFIC SALES VOLUMES.
              </p>
            </div>

            <div>
              <h3 className="text-lg font-bold text-white mb-2">14. Dispute Resolution</h3>
              <p className="mb-3">
                In the event of any dispute arising from these Terms or our services:
              </p>
              <ul className="list-disc pl-6 space-y-2">
                <li><strong>Informal Resolution:</strong> Contact us first at hello@innovend.net to resolve informally</li>
                <li><strong>Mediation:</strong> If unresolved, disputes will be submitted to mediation before litigation</li>
                <li><strong>Arbitration:</strong> Any unresolved disputes will be settled by binding arbitration in Maryland</li>
                <li><strong>Governing Law:</strong> These Terms are governed by Maryland state law</li>
                <li><strong>Venue:</strong> Any legal action must be brought in Montgomery County, Maryland</li>
              </ul>
            </div>

            <div>
              <h3 className="text-lg font-bold text-white mb-2">15. Privacy</h3>
              <p>
                Your use of our services is also governed by our Privacy Policy, which explains how we collect, use, and protect your personal information. Please review our Privacy Policy to understand our practices.
              </p>
            </div>

            <div>
              <h3 className="text-lg font-bold text-white mb-2">16. Severability</h3>
              <p>
                If any provision of these Terms is found to be invalid or unenforceable, the remaining provisions will remain in full force and effect. The invalid provision will be modified to the minimum extent necessary to make it valid and enforceable.
              </p>
            </div>

            <div>
              <h3 className="text-lg font-bold text-white mb-2">17. Entire Agreement</h3>
              <p>
                These Terms, together with our Privacy Policy and any written agreements between you and InnoVend, constitute the entire agreement between the parties and supersede all prior or contemporaneous agreements, representations, or understandings.
              </p>
            </div>

            <div>
              <h3 className="text-lg font-bold text-white mb-2">18. Assignment</h3>
              <p>
                You may not assign or transfer these Terms or your account without our prior written consent. We may assign these Terms to any successor or affiliate without notice or consent.
              </p>
            </div>

            <div>
              <h3 className="text-lg font-bold text-white mb-2">19. Force Majeure</h3>
              <p>
                Neither party shall be liable for delays or failures in performance resulting from causes beyond reasonable control, including but not limited to acts of God, natural disasters, war, terrorism, labor disputes, government actions, or supply chain disruptions.
              </p>
            </div>

            <div>
              <h3 className="text-lg font-bold text-white mb-2">20. Contact Information</h3>
              <p>
                For questions about these Terms of Service, please contact us:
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
                By using InnoVend's services, you acknowledge that you have read, understood, and agree to be bound by these Terms of Service.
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
