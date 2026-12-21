import { fetchRealFlowSessionContext, executeRealFlowBatchRpc, extractFlowImageUrl } from "../server/googleFlowRpcClient.ts";
import { googleFlowProvider } from "../server/googleFlowProvider.ts";

const rawCookies = `# Netscape HTTP Cookie File
# https://curl.haxx.se/rfc/cookie_spec.html
# This is a generated file! Do not edit.

.google.com	TRUE	/	FALSE	1795849939	SEARCH_SAMESITE	CgQI_aAB
.google.com	TRUE	/	TRUE	1808127097	AEC	Aaa9EJq7NQk5EACyQbXokWrUjONsmaYOzQMmdOL_5R7YP--v0slzeQ3_cw
.google.com	TRUE	/	FALSE	1808127203	SID	g.a000DwkQy0Cp61oiGmSd85hR5_yy5VH49iBiRW8RgGlQqZjpD4lAXCHOXt4rzOTmfgVRQ84m2gACgYKAXASARISFQHGX2MiCnaSl83mSUJ_WndCKB2g1xoVAUF8yKqLheaci3q7hErZEyk0TOdQ0076
.google.com	TRUE	/	TRUE	1808127203	__Secure-1PSID	g.a000DwkQy0Cp61oiGmSd85hR5_yy5VH49iBiRW8RgGlQqZjpD4lANEqr4rQRl9HDXsWH-RkW9gACgYKAV0SARISFQHGX2Mi8gKjeLys4HkkxomgV_9QPhoVAUF8yKr-4_Br42iX-Df_Koiih_M00076
.google.com	TRUE	/	TRUE	1808127203	__Secure-3PSID	g.a000DwkQy0Cp61oiGmSd85hR5_yy5VH49iBiRW8RgGlQqZjpD4lAaslGce8DhlMKtDhSKpvG6QACgYKAb8SARISFQHGX2MiTR01xh0VwNbK_Y5yodSsghoVAUF8yKrXJeeWsf_RZjPnFCb7Mw8D0076
.google.com	TRUE	/	FALSE	1808127203	HSID	AUeI1sqk9zcePXt_N
.google.com	TRUE	/	TRUE	1808127203	SSID	AiLhZpQL0_YCtpb6i
.google.com	TRUE	/	FALSE	1808127203	APISID	qXclQ1ODB5JahNG3/ACuwn6pKPTas7dkXu
.google.com	TRUE	/	TRUE	1808127203	SAPISID	DW4rteVvCKDLl--b/A4LzopsGAoA8AsRei
.google.com	TRUE	/	TRUE	1808127203	__Secure-1PAPISID	DW4rteVvCKDLl--b/A4LzopsGAoA8AsRei
.google.com	TRUE	/	TRUE	1808127203	__Secure-3PAPISID	DW4rteVvCKDLl--b/A4LzopsGAoA8AsRei
.google.com	TRUE	/	TRUE	1808381804	NID	CpEDCAESwwIBOxGDSGSxm2YQTwPMcvBpbJ6g396ArcRVHfN_B3sd51a3IDiXfPmzbT_NHuKabb7xUjUcUUPX1XZxN_OSZ622Qj8sg5niOFKWuzelSU6L_tp-vs3p4kE3dRfR947HB5OgHycAmO7JSPSGzY5RwPU3Umy5nfB25ilyQPfTraK9ALE9vzVwfB4AKx-gAXV4pCkaHbIl3sTUlr_W_ME4gp9udWNLpDu0LFkDELZ9cOIQBOR5Oo7rc46jLK9F0YaQMD1W6A_EUaDtmNRj_zpFSZCxzkr4rs8KY1UMcYiWugNK_gvkgTr7BbhqMgmbZNhtkeDvYp7un8z_aemG6p37iNpB5Q5ehSzf0bnpjyvN3d7HZlKBLJ_lXOPBDkQy0bJSZ8KjKCW8sv8Mti-LgfQNcsnEVd5Xz-E-b4PCvTyXPD4x23Ze7CgBMkUB0qwHz4UjTGqBHIbSA_ww-g6wYVX78cevMmxxbkeftFcYNngVky4Z-B_cUtCRxFT0uQwJe3385Xi6GAw9l-iT7zXftgk
flow.google.com	FALSE	/	TRUE	1808381837	OSID	g.a000EAkQy-GapPHO4TqWZp7aOLPuvYkDeNMeLtsaN8PFm0P8S-kV3EVQttYtAHB91RIx6Fx5LwACgYKAe4SARISFQHGX2MiKXCdOhF-EMjYtnvEt7oFBRoVAUF8yKoJRfdNOcrnfZYsPe1s3hKX0076
flow.google.com	FALSE	/	TRUE	1808381837	__Secure-OSID	g.a000EAkQy-GapPHO4TqWZp7aOLPuvYkDeNMeLtsaN8PFm0P8S-kV7HjqEr2EUfuKdZnRNzqQyQACgYKAZMSARISFQHGX2MipL7swgwZtMqRmeYwehwmLRoVAUF8yKr9faXdFZuXFm0uBfcUDCMn0076
.google.com	TRUE	/	FALSE	1808385465	SIDCC	APD_SKGK7O--lpto5pZ627zeNT-CQDC-97axTde5Xt1T5jXA3j5H_Jj0g7-CoYhNguT5u2EC4w
.google.com	TRUE	/	TRUE	1808385465	__Secure-1PSIDCC	APD_SKHJP9jXexHjuNtJBzJ-w2jMWeQ99rkE5XbgqnL-kheXe5wmeQKtFYSM_OfSHnyghnEmRQ
.google.com	TRUE	/	TRUE	1808385465	__Secure-3PSIDCC	APD_SKG444rkCV6XHQjSHMPR_T7POih1dvGbov9D3W4irSMO-gB11eyy8U6zhelu-s_IwSdxBis
`;

async function main() {
  const parsed = googleFlowProvider.session.parseCredentials(rawCookies);
  const targetProjectId = "40fdd858-5175-4f67-971d-d25eaa381c10";
  const projectPath = `/project/${targetProjectId}`;
  const ctx = await fetchRealFlowSessionContext(parsed.cookiesMap, projectPath);

  const res = await executeRealFlowBatchRpc({
    rpcId: "Zzl0ze",
    payload: [`projects/${targetProjectId}`, null, null, null, [1]],
    cookiesMap: parsed.cookiesMap,
    sourcePath: projectPath,
    sessionContext: ctx,
    timeoutMs: 30000,
  });

  console.log("Zzl0ze ok:", res.ok);
  if (res.ok && Array.isArray(res.innerJson)) {
    console.log("Workflows innerJson[1]:", JSON.stringify(res.innerJson[1], null, 2)?.slice(0, 1000));
    console.log("Media innerJson[2]:", JSON.stringify(res.innerJson[2], null, 2)?.slice(0, 1000));
    const imgUrl = extractFlowImageUrl(res.innerJson);
    console.log("Extracted image URL:", imgUrl);
  }
}

main().catch(console.error);
