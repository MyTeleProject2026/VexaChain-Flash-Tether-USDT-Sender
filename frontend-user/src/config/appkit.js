import { createAppKit } from "@reown/appkit/react";
import { EthersAdapter } from "@reown/appkit-adapter-ethers";
import { mainnet } from "@reown/appkit/networks";

const projectId = import.meta.env.VITE_WALLETCONNECT_PROJECT_ID;
if (!projectId) console.error("VITE_WALLETCONNECT_PROJECT_ID is missing. Configure it in the Render user frontend environment.");

const networks = [mainnet];
const metadata = {
  name: "VexaChain",
  description: "Temporary demonstration record management",
  url: typeof window !== "undefined" ? window.location.origin : "https://vexachain-user.onrender.com",
  icons: ["https://vexachain-user.onrender.com/favicon.ico"]
};

// EVM wallet connection is used only to authenticate the creator of VexaChain records.
// The selected recipient network is metadata; this app does not broadcast transactions.
export const appKit = projectId
  ? createAppKit({
      adapters: [new EthersAdapter()],
      networks,
      projectId,
      metadata,
      defaultNetwork: mainnet,
      features: { analytics: false, email: false, socials: false }
    })
  : null;
