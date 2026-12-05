
const TOTAL_APARTAMENTOS = 44;

const APARTAMENTOS_Q18 = [
    "01", "02", "03", "04",
    "11", "12", "13", "14",
    "21", "22", "23", "24",
    "31", "32", "33", "34",
    "41", "42", "43", "44",
    "51", "52", "53", "54",
    "61", "62", "63", "64",
    "71", "72", "73", "74",
    "81", "82", "83", "84",
    "91", "92", "93", "94",
    "101", "102", "103", "104"
];

const QUOTA_MENSAL = 12000;
const DIA_VENCIMENTO_QUOTA = 15;
const PRIMEIRO_PERIODO = "2027-01";

const SUPER_ADMIN_UID = "Xqrpdk83QsUjHegl13hIxXExT9x2";

const ROLES = [
    "super_admin",
    "admin",
    "resident"
];

const IDS_APARTAMENTOS_Q18 = new Set(
    APARTAMENTOS_Q18.map(numero => `Q18A${numero}`)
);

module.exports = {
    TOTAL_APARTAMENTOS,
    APARTAMENTOS_Q18,
    QUOTA_MENSAL,
    DIA_VENCIMENTO_QUOTA,
    PRIMEIRO_PERIODO,
    SUPER_ADMIN_UID,
    ROLES,
    IDS_APARTAMENTOS_Q18
};
