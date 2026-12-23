// The site's own configuration: values that change with the release, versioned
// with the code and read by the app and by the build. No import and no `@/`
// alias, because next.config.ts loads this file by its relative path.

// One service of the church: a day, its name when it has one, and its hours.
type ServiceTime = { day: string; name?: string; times: string };

// Provisional values (C3.6): the prototype's, which look invented, and a
// contact on a reserved domain, since the repository is public. Each changes
// here alone, with no change to a layout.
const address =
  "Rua das Acácias, 742, Jardim Paulistano, Sorocaba, SP, 18040-000";

const serviceTimes: readonly ServiceTime[] = [
  { day: "Domingo", times: "09h e 18h" },
  { day: "Quarta-feira", name: "Estudo Bíblico", times: "19h30" },
  { day: "Sábado", name: "Células de Jovens", times: "19h00" },
];

export const siteConfiguration = {
  // Where the photos' variants are served from (C2.3). In R1 it is a path of
  // the app itself; in R4, with the public bucket and the media subdomain, only
  // this value changes.
  photosBaseUrl: "/photos",
  // The one contact (C3.6): an e-mail address, or an `https:` address such as
  // a WhatsApp link or an external form. src/domain/config/site-contact.ts
  // refuses any other.
  contact: "contato@dgformacao.example",
  address,
  serviceTimes,
  // The search of the address above on a map: a link to another site, which
  // the person follows only by clicking it.
  mapUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`,
} as const;
