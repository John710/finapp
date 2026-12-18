// @ts-nocheck -- ported from the JS vitest suite; typed coverage grows with new tests

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  detectFormat,
  parseCamt,
  parseOfx,
  parseQif,
  parseStatement,
} from "../src/lib/server/statement-formats.ts";

// The samples below are trimmed copies of what banks really hand out: an OFX
// 1.x SGML file (tags are never closed), an OFX 2.x XML file (they are), a QIF
// file with a transfer and a split, and a CAMT.053 with both directions.

const OFX = `OFXHEADER:100
DATA:OFXSGML
VERSION:102
SECURITY:NONE
ENCODING:USASCII

<OFX>
<BANKMSGSRSV1><STMTTRNRS><TRNUID>1</TRNUID>
<STMTRS>
<CURDEF>RUB
<BANKACCTFROM><BANKID>044525225</BANKID><ACCTID>40817810099910004312</ACCTID><ACCTTYPE>CHECKING</ACCTTYPE></BANKACCTFROM>
<BANKTRANLIST>
<DTSTART>20260301
<DTEND>20260331
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20260305120000.000[-5:EST]<TRNAMT>-1234.56<FITID>A1<NAME>PYATEROCHKA<MEMO>Moscow</STMTTRN>
<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20260310<TRNAMT>50000.00<FITID>A2<NAME>SALARY</STMTTRN>
<STMTTRN><TRNTYPE>XFER<DTPOSTED>20260311<TRNAMT>-500.00<FITID>A3<NAME>TO SAVINGS</STMTTRN>
</BANKTRANLIST>
</STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>
`;

const OFX_XML = `<?xml version="1.0" encoding="UTF-8"?>
<?OFX OFXHEADER="200" VERSION="211"?>
<OFX>
  <BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>USD</CURDEF>
    <BANKACCTFROM><ACCTID>000123456789</ACCTID></BANKACCTFROM>
    <BANKTRANLIST>
      <STMTTRN>
        <TRNTYPE>POS</TRNTYPE>
        <DTPOSTED>20260305</DTPOSTED>
        <TRNAMT>-9.99</TRNAMT>
        <FITID>A9</FITID>
        <NAME>COFFEE</NAME>
      </STMTTRN>
    </BANKTRANLIST>
  </STMTRS></STMTTRNRS></BANKMSGSRSV1>
</OFX>
`;

const QIF = `!Type:Bank
D03/05/2026
T-1,234.56
PPYATEROCHKA
MMoscow
LGroceries
^
D03/10/2026
T50000.00
PSALARY
LSalary
^
D03/12/2026
T-500.00
PMove to savings
L[Savings]
^
D03/15/2026
T-100.00
PSplit record
LX
SX
$-60.00
SY
$-40.00
^
`;

const CAMT = `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02">
  <BkToCstmrStmt>
    <GrpHdr><MsgId>MSG-1</MsgId><CreDtTm>2026-03-31T10:00:00</CreDtTm></GrpHdr>
    <Stmt>
      <Id>STMT-1</Id>
      <Acct><Id><IBAN>DE89370400440532013000</IBAN></Id><Ccy>EUR</Ccy></Acct>
      <Ntry>
        <Amt Ccy="EUR">1234.56</Amt>
        <CdtDbtInd>DBIT</CdtDbtInd>
        <BookgDt><Dt>2026-03-05</Dt></BookgDt>
        <NtryDtls><TxDtls><RmtInf><Ustrd>PAYMENT TO SHOP</Ustrd></RmtInf></TxDtls></NtryDtls>
      </Ntry>
      <Ntry>
        <Amt Ccy="EUR">5000.00</Amt>
        <CdtDbtInd>CRDT</CdtDbtInd>
        <BookgDt><DtTm>2026-03-10T00:00:00</DtTm></BookgDt>
        <AddtlNtryInf>Salary March</AddtlNtryInf>
      </Ntry>
      <Ntry>
        <Amt Ccy="EUR">10.00</Amt>
        <CdtDbtInd>DBIT</CdtDbtInd>
        <ValDt><Dt>2026-03-12</Dt></ValDt>
        <EndToEndId>END-42</EndToEndId>
      </Ntry>
    </Stmt>
  </BkToCstmrStmt>
</Document>
`;

describe("detectFormat", () => {
  it("recognizes each format from its content, not its name", () => {
    assert.strictEqual(detectFormat(OFX), "ofx");
    assert.strictEqual(detectFormat(OFX_XML), "ofx");
    assert.strictEqual(detectFormat(QIF), "qif");
    assert.strictEqual(detectFormat(CAMT), "camt");
    assert.strictEqual(detectFormat("date;amount\n2026-03-05;-10\n"), "csv");
  });

  it("does not mistake a CSV whose first header starts with a bang for QIF", () => {
    assert.strictEqual(detectFormat("date_amount;note\n2026-03-05;-10\n"), "csv");
  });

  it("follows an explicit format when the caller knows better", () => {
    const parsed = parseStatement("D03/05/2026\nT-10\n^", {
      format: "qif",
      dateFormat: "MM/DD/YYYY",
    });
    assert.strictEqual(parsed.format, "qif");
    assert.strictEqual(parsed.rows.length, 1);
  });
});

describe("parseOfx", () => {
  it("reads the account, the currency and the signed rows of a 1.x SGML file", () => {
    const { rows, issues, account } = parseOfx(OFX);
    assert.deepStrictEqual(account, { name: "40817810099910004312", currency: "RUB" });
    // The third entry is a transfer to another account: reported, not imported.
    assert.deepStrictEqual(issues, [{ row: 3, code: "import_row_transfer", params: {} }]);
    assert.strictEqual(rows.length, 2);
    assert.partialDeepStrictEqual(rows[0], {
      row: 1,
      date: "2026-03-05",
      amount: "-1234.56",
      type: "expense",
      note: "PYATEROCHKA - Moscow",
    });
    assert.partialDeepStrictEqual(rows[1], {
      date: "2026-03-10",
      amount: "50000",
      type: "income",
      note: "SALARY",
    });
  });

  it("reads a 2.x XML file whose tags are closed", () => {
    const { rows, account } = parseOfx(OFX_XML);
    assert.deepStrictEqual(account, { name: "000123456789", currency: "USD" });
    assert.strictEqual(rows.length, 1);
    assert.partialDeepStrictEqual(rows[0], {
      date: "2026-03-05",
      amount: "-9.99",
      type: "expense",
      note: "COFFEE",
    });
  });
});

describe("parseQif", () => {
  it("reads dates, payees, memo and the category of a bank section", () => {
    const { rows } = parseQif(QIF);
    assert.strictEqual(rows.length, 3);
    assert.partialDeepStrictEqual(rows[0], {
      date: "2026-03-05",
      amount: "-1234.56",
      type: "expense",
      note: "PYATEROCHKA - Moscow",
      category: "Groceries",
    });
    assert.partialDeepStrictEqual(rows[1], { date: "2026-03-10", amount: "50000", type: "income" });
  });

  it("does not import a transfer to another account", () => {
    const { issues } = parseQif(QIF);
    assert.deepStrictEqual(issues, [{ row: 3, code: "import_row_transfer", params: {} }]);
  });

  it("keeps a split record as one row with the total, never as separate legs", () => {
    const { rows } = parseQif(QIF);
    assert.partialDeepStrictEqual(rows[2], { date: "2026-03-15", amount: "-100", type: "expense" });
  });

  it("reads a European dot date day-first and a two-digit year as 20xx", () => {
    const dotted = parseQif("!Type:Bank\nD05.03.2026\nT-10\nPCafe\n^");
    assert.strictEqual(dotted.rows[0].date, "2026-03-05");
    const short = parseQif("!Type:Bank\nD3/5/26\nT-10\nPCafe\n^");
    assert.strictEqual(short.rows[0].date, "2026-03-05");
  });

  it("honours the chosen date format for a slash date", () => {
    const parsed = parseQif("!Type:Bank\nD03/05/2026\nT-10\nPCafe\n^", {
      dateFormat: "DD/MM/YYYY",
    });
    assert.strictEqual(parsed.rows[0].date, "2026-05-03");
  });

  it("turns a credit-card charge into an expense and a payment into income", () => {
    const parsed = parseQif("!Type:CCard\nD03/05/2026\nT45.00\nPShop\n^");
    assert.strictEqual(parsed.rows[0].type, "expense");
    const payment = parseQif("!Type:CCard\nD03/06/2026\nT-500.00\nPBank\n^");
    assert.strictEqual(payment.rows[0].type, "income");
  });

  it("reports a record without a date instead of guessing one", () => {
    const parsed = parseQif("!Type:Bank\nT-10\nPCafe\n^");
    assert.deepStrictEqual(parsed.rows, []);
    assert.strictEqual(parsed.issues[0].code, "import_row_missing_date");
  });
});

describe("parseCamt", () => {
  it("reads the account, the currency and both directions", () => {
    const { rows, account } = parseCamt(CAMT);
    assert.deepStrictEqual(account, { name: "DE89370400440532013000", currency: "EUR" });
    assert.strictEqual(rows.length, 3);
    assert.partialDeepStrictEqual(rows[0], {
      date: "2026-03-05",
      amount: "1234.56",
      type: "expense",
      note: "PAYMENT TO SHOP",
    });
    assert.partialDeepStrictEqual(rows[1], {
      date: "2026-03-10",
      amount: "5000",
      type: "income",
      note: "Salary March",
    });
    assert.strictEqual(rows[1].type, "income");
  });

  it("falls back to the value date and to the end-to-end id", () => {
    const { rows } = parseCamt(CAMT);
    assert.partialDeepStrictEqual(rows[2], {
      date: "2026-03-12",
      amount: "10",
      type: "expense",
      note: "END-42",
    });
  });

  it("takes the currency from the amount when the account has none", () => {
    const { rows, account } = parseCamt(CAMT.replace("<Ccy>EUR</Ccy>", ""));
    assert.strictEqual(account.currency, null);
    assert.strictEqual(rows[0].currency, "EUR");
  });
});
