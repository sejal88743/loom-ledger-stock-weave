# NEWTECH (INFO19) Accounting ERP — Architecture, UI & Formula Documentation

> **Analysis Basis**: Static reverse engineering of `D:\NIFO19` using **REA MCP** (`open_binary`, `inspect_pe_imports`, `inspect_pe_resources`), VB6 PE binary structure parsing (`NEWTECH.exe`), ADODB schema/metadata inspection of unlocked `.mdb` databases, Crystal Reports (`.rpt`) formula scanning, and Excel VAT/CST template inspection (`vat\*.xls`).
> **Privacy Note**: No customer names, phone numbers, addresses, PANs, GSTINs, or embedded passwords are included in this document. Numeric bill examples are anonymized.
> **Fact Classification**: Claims are labeled **Observed** (directly read from binary, schema, SQL, config, or report), **Derived** (verified mathematically across rows), or **Unknown** (requires password-protected DBs or runtime execution).

---

## 1. Password-Protected & Restricted Files (Action Needed)

During inspection of all database files across `D:\NIFO19`, the following files require a password or workgroup credentials and were **not** opened or bypassed:

| File Path | Size | Status | Error / Note |
| :--- | ---: | :--- | :--- |
| `D:\NIFO19\Main.Mdb` | 892,928 bytes | **Password Protected** | `ACE.OLEDB.12.0`: `Not a valid password.` (Likely stores company registry, users, permissions, and app config; referenced in `NEWTECH.exe` SQL such as `PERMISSION` / `MENU` / `COM_GSTNO`). |
| `D:\NIFO19\REPORT.mdb` | 9,633,792 bytes | **Password Protected** | `ACE.OLEDB.12.0`: `Not a valid password.` (Likely stores report settings, temporary staging tables, or `DayBook` staging table — exact schema **Unknown** until unlocked). |
| `D:\NIFO19\Security.mdw` | 241,664 bytes | Workgroup Security File | MS Access Jet workgroup security metadata file (`.mdw`). Needed if user-level Access security is enforced alongside any `.mdb`. |

> **All other `.mdb` / `.accdb` databases opened without a password**:
> `D:\NIFO19\database\patiya2026.mdb` (active DB per `PATH.TXT`, 188 tables/views), `D:\NIFO19\AllComp.mdb` (199 MB, 5 consolidated tables with live numeric records), `D:\NIFO19\LOOMS.mdb` (198 tables/views), `D:\NIFO19\loom.mdb`, `D:\NIFO19\P24.mdb`, `D:\NIFO19\New folder\New Microsoft Office Access 2007 Database.accdb`, and `D:\NIFO19\Report\arihant\query.mdb`.
> *(Note: `D:\NIFO19\AADHAR.zip` was intentionally left untouched.)*

Once passwords for `Main.Mdb` and `REPORT.mdb` are supplied, Section 4.5 (`DayBook` table schema), Section 4.7 (`USER`/`PERMISSION` schema), and report configuration tables can be completed.

---

## 2. Executive Architecture & Stack Overview

### 2.1 REA Binary Evidence

| Artifact | SHA-256 / Size | Format & Compiler | REA Evidence / Result |
| :--- | :--- | :--- | :--- |
| `D:\NIFO19\NEWTECH.exe` | `3cc07a271eee9c12769e37157a9d8816146cbdb0419679a7e81173f9c0fd4b2e` (25,206,784 bytes) | PE32 x86, **Visual Basic 6 (native code)** | `inspect_pe_imports` (`ev_632992964bafaf3ee7c2a520a58019e0357b78effcfbc134731f9109b31a5184`, parent `ev_b2bd0d6645362a7022183de97e37fe166e9f05f7a2095efd3c58884615db1c59`): single DLL import `MSVBVM60.DLL` (113 functions). `inspect_pe_resources` failed (`malformed`: `RT_GROUP_ICON length does not match its image count`). |
| `D:\NIFO19\2019.exe` | 21,954,560 bytes | Older VB6 build | Contains 55 UTF-16LE `GST`, 8 `HSN`, 337 `VAT` strings (vs. 81 `GST`, 8 `HSN`, 549 `VAT` in `NEWTECH.exe`). |
| `D:\NIFO19\NEWTECH3333.exe` | 20,811,776 bytes | Older VB6 build | Same `HSN`/`GST`/`VAT` string counts as `2019.exe`. |

**VB6 Project Metadata (Observed from `VB5!` header at offset `0x1684` in `NEWTECH.exe`)**:
- **Project Name / Exe / Description**: `NEWTECH`
- **Compiled VB6 Objects**: **342 total** — **320 Forms (`0x00018083`)**, **17 Modules (`0x00018001`)**, **5 Classes (`0x00118003` / `0x00118043`)**
- **GUI Controls**: ActiveX skinning (`ACTSKIN4.OCX`, `skin/`), barcode OCX (`BARCODE.ocx`), Crystal Reports (`.rpt` — 920 files in `Report\`, 512 in `POYREPORT\`, 56 in `COMP\`), raw DOS printing (`ADMIN.bat`, `file.bat` → `> prn`).
- **Sync Integration**: `D:\NIFO19\database\sync_automation.py` uses Selenium + PyAutoGUI to upload `D:\NIFO19\database\patiya2026.mdb` to `https://hariom145.lovable.app/settings`.
- **Active Database Pointer** (`D:\NIFO19\PATH.TXT`):
  ```text
  D:\NIFO19\database\patiya2026.mdb
  PATTIYA26
  ADMIN
  ```
- **Active Menu Config** (`D:\NIFO19\USER\MENU.TXT`): 159 `;`-delimited entries (`Caption;MenuControlName;Enabled;Add;Edit;Delete`).

### 2.2 Important Architectural Finding: Pre-GST Core with Repurposed GST Billing

**Observed** across `NEWTECH.exe`, `patiya2026.mdb`, `LOOMS.mdb`, `AllComp.mdb`, and `Report\`:
- `NEWTECH.exe` has **0 hits** (both ASCII and UTF-16LE) for `CGST`, `SGST`, `IGST`, and `GSTR`.
- The `P_GSTNo` field originally represented **Gujarat Sales Tax No.** (GST Act 1969 — observed in `NEWTECH.exe` literal strings: `ent. 208(I)of the GST Act,1969`, `50 of the GST Act, 1969`).
- **How GST (post-July 2017) actually runs in production** (verified from `AllComp.mdb` live rows + `YCenBill GST.rpt` / `YCenBill GST FORMAT.rpt`):
  - Legacy excise/VAT columns in `SalesMst` are **repurposed** to carry **CGST** and **SGST**!
  - In `SAL1` (5% GST grey cloth sales): `SAL_NCCD` = `2.5`% (SGST), `SAL_NCCDAMT` = SGST amount, `SAL_TXVAT` = `2.5`% (CGST), `SAL_TXAMT` = CGST amount, and `Sal_DisAmt` mirrors SGST amount (**not** subtracted).
  - In `PUR4` (12% GST yarn purchase): `SAL_TXVAT` = `6`% (CGST), `SAL_TXAMT` = CGST amount, `Sal_DisAmt` = SGST amount (6%).
  - Crystal Report templates `Report\YCenBill GST.rpt`, `Report\YCenBill GST FORMAT.rpt`, and `Report\MUMPLYVATHSN.RPT` format those legacy columns as GST/HSN invoices.

---

## 3. Navigation & End-to-End Accounting Workflow

`mdiLoom` (252 controls, 243 menu items) is the MDI parent shell. Menu access is filtered by `USER\MENU.TXT` (and `PERMISSION` / `MENU` table in `Main.Mdb`).

```mermaid
flowchart LR
    LOGIN["frmLogIn / frmCompany"] --> MDI["mdiLoom (243 Menus)"]
    MDI --> MST["Masters\n(Party, Item, Group, Unit,\nCategory, Khata, Broker, TDS)"]
    MST --> PROD["Textile Ops\n(Beam, Patia, Taka, Packing,\nChallan, Job Work)"]
    PROD --> TXN_S["Sales / Billing\n(frmSales, frmSalGeneral,\nfrmSalRetail, frmExSales)"]
    MST --> TXN_P["Purchase / Inward\n(frmPurchase, frmPurRetail,\nfrmGeneral, frmPO)"]
    TXN_S --> SALES_DB[("SalesMst + SalSubMst\n(Sal_Type: SAL*, RET*)")]
    TXN_P --> PUR_DB[("SalesMst + SalSubMst\n(Sal_Type: PUR*, RPT*)")]
    TXN_S --> STK_DB[("StockMst + ItemMst\n(I_Qty, I_RQty)")]
    TXN_P --> STK_DB
    SALES_DB --> ACC[("AccLedger\n(Double-Entry: SUM=0)")]
    PUR_DB --> ACC
    VOU["Cash / Bank / JV / DB/CR Note\n(frmLedgerSh, frmJV, frmDCNote)"] --> L_DB[("LedgerMst + LedgerSubMst")]
    L_DB --> ACC
    VOU --> REC_DB[("RecMst\n(Bill Adjustments)")]
    SALES_DB --> REC_DB
    PUR_DB --> REC_DB
    ACC --> LED["Party Ledger, Daybook,\nTrial Bal, P&L, Balance Sheet"]
    REC_DB --> OUT["Outstanding & Interest\n(frmOutStanding, frmInterest)"]
    SALES_DB --> TAX["GST / VAT / CST / CENVAT\n(frmTaxReport, frmCForm, .rpt, .xls)"]
    PUR_DB --> TAX
    STK_DB --> STK_RPT["Stock Reports & Year-End\n(frmStockStatus, frmClosingStock, frmCloseYear)"]
```

**Core Posting Rule (Observed in `NEWTECH.exe` SQL & `AllComp.mdb`)**:
- Every financial document writes balanced double-entry rows to `AccLedger` (`SUM(Led_Amount) = 0` per `Led_Type` — verified on all 1,306 rows of `AllComp.mdb`):
  - **Debit (`DB`)**: `Led_Amount > 0`
  - **Credit (`CR`)**: `Led_Amount < 0`
- Sales invoices carry **positive** `Sal_NetAmt`; Purchase bills carry **negative** `Sal_NetAmt`.
- **Single-Table Storage**: Sales, Sales Return, Purchase, Purchase Return, General Purchase, and Millgin Purchase **all share `SalesMst` + `SalSubMst`**, discriminated by `Sal_Type` / `SSM_Type` prefixes (`SAL*`, `RET*`, `PUR*`, `RPT*`, `PURGEN`, `PURMIL`, `SALGEN`).

---

## 4. Module-by-Module UI Screens, Input Fields & Tables

> Note: Exact VB6 control names were extracted directly from `OptionalObjectInfo` → `ControlInfo` tables in `NEWTECH.exe`. Control type prefixes follow standard VB6 conventions (`txt`=TextBox, `cmb`=ComboBox, `msk`/`dt`/`DTP`=Date/Mask, `chk`=CheckBox, `opt`=Radio, `grd`/`lvw`/`lst`=Grid/List, `cmd`=Button, `lbl`=Label, `fram`/`Frame`=Container, `mnu`=Menu).

### 4.1 Sales / Billing Module

**Menu Path (`USER\MENU.TXT`)**: `Sales / Outward Menu` (`mnuSale`) → Sales Bill (`mnuSaleBill`), Sales Return (`mnuSalReturn`), Delivery Challan (`mnuDelChalan`), Labour Bill (`mnuLabourBillEnt`).

**Primary Forms & Input Fields**:
1. **`frmSales`** (157 controls — primary GST/VAT/Excise Sales Invoice)
   - **Header & Party**: `cmbBook`, `txtInvNo`, `mskInvDt` / `dtDate`, `txtType`, `txtParty`, `txtConsign`, `txtPAdd`, `txtTin`, `txtBroker`, `txtBrPer`, `txtBrAmt`, `txtCrDays`, `txtDueDate`, `txtCostCenter`, `txtMyNo`, `txtGRN`
   - **Challan / Transport**: `cmbChNo`, `mskChDt`, `txtVhNo`, `dtPrep`, `dtRem`, `txtLot` (`cmbLot`), `cmbCompany`, `cmbGroup`, `cmbGrade`, `cmbThickness`, `cmbUnit`
   - **Line-Item Grid & Totals**: `grd`, `lvwCrill`, `txtTotTaka`, `txtTotMtr`, `txtTotQty`, `txtGrRt`, `txtTotAmt`, `txtPert`
   - **Discounts, Charges & Taxes**: `txtDisRt`, `txtDisAmt`, `txtCDQty`, `txtCDQtyAmt`, `txtCAmt`, `txtCPer`, `txtAdd`, `txtLess`, `txtFrPer`, `txtFrAmt`, `txtInsPer`, `txtInsAmt`, `txtBED`, `txtBEDAmt`, `txtECess`, `txtECessAmt`, `txtShPer`, `txtShAmt`, `txtNCCD`, `txtNccdAmt`, `txtDuty`, `txtVatTax`, `txtVatTaxAmt`, `txtATax`, `txtATaxAmt`, `txtCST`, `txtSerPer`, `txtSerAmt`, `txtNetAmt`
   - **Flags**: `optTax`, `optRetail`, `optCST`, `chkBackDate`, `chkExport`, `chkForm`
   - **Actions**: `cmdNew`, `cmdEdit`, `cmdSave`, `cmdUpdate`, `cmdDelete`, `cmdCancel`, `cmdShow`, `cmdRefresh`, `cmdChange`, `cmdNRGPUpdate`, `cmdUtility`, `cmdClose`
2. **Variant Billing Forms**:
   - `frmSalGeneral` (70 controls): General/service/misc sales (`txtInvNo`, `mskInvDt`, `txtParty`, `txtBook`, `txtQty`, `txtRate`, `txtAmt`, `txtDisRt`/`Amt`, `txtAddRt`/`Amt`, `txtEXPer`/`ExAmt`, `txtAddTax`/`Amt`, `txtCommAmt`, `txtNetAmt`, `cmbBase`, `cmdTDS`).
   - `frmSalRetail` (90 controls): Retail billing (`txtGross`, `txtSTax`/`TaxAmt`, `txtVatAmt`, `txtAdvance`, `txtLtr`, `cmbSP`, `cmbVehicle`, `cmbKit`, `txtTank`).
   - `frmExSales` (98 controls): Excise invoice (`txtBED`/`AEDAmt`, `txtESC`/`ESCAmt`, `txtTotDuty`, `mskPrDt`/`PrTm`, `mskRmDt`/`RmTm`, `cmdF402`, `cmdF403`).
   - `frmDirectSales` (42 controls): Simplified direct sales (`txtAmount`, `txtRecAmt`, `chkReturn`).
   - `frmJobSales` (39 controls): Job-work invoice linked to `lvwChallan`.
   - `frmSareeSales` (111 controls): Saree billing (`grdSaree`, `cmbCutType`, `txtScreenName`, `txtFPer`/`Amt`, `txtAL2`, `txtStockQty`/`Amt`).
   - `frmJariSales` (52 controls): Jari sales (`txtNos`, `txtWgt`, `txtCounter`, `txtOther`).
   - `frmMall` (137 controls): Retail POS/Mall billing (cash/card split: `txtCardAmt`, `txtCardNo`, `txtCardCasAmt`, `txtBankAmt`, `txtCreditAmt`, `txtCustGiven`, `txtCustReturn`, `cmbCard`, `cmbCardType`, `cmbBank`, `chkSMS`, `chkDirectPrint`).
   - `frmMSalesSu` (89 controls), `frmMSalesPly` (111 controls), `frmMSalesSh` (105 controls): Industry-specific variants (plywood/sq.ft., hardware/sizes, replacement qty `txtRQty`/`RPer`/`RAmt`).
   - `frmRentBill` (48 controls): Rental billing (`lvwRent`, `mskFrom`/`To`, `S6SALESMST`/`S6SALSUBMST`).

**Database Tables**: `SalesMst` (106 columns), `SalSubMst` (25 columns), `S6SALESMST`/`S6SALSUBMST`, `SALDep` (book serial counters), `PrintCopy`.

**Key Fields**:
- `SalesMst`: `SAL_CODE` (bill no.), `Sal_InvDt`, `SAL_CHNO`/`CHDT`, `SAL_PCODE`/`Sal_PName`, `SAL_BRCODE`/`SAL_BRNAME`, `Sal_CrDay`, `Sal_DueDate`, `Sal_TotTaka`, `Sal_TotMtr`, `Sal_TotWeight`, `Sal_Rate`, `Sal_Amt`, `Sal_DisRt`/`DisAmt`, `Sal_AddRt`/`AddAmt`, `SAL_BED`/`SED`/`AED`/`NCCD` (+ `*AMT`), `SAL_TXVAT`/`SAL_TXAMT`, `SAL_BF1..4*` (multi-slab VAT buckets), `SAL_TOTVAT`, `SAL_TOTTAX`, `SAL_NETVAT`, `SAL_FRAMT` (freight), `SAL_RFAMT` (round-off), `Sal_NetAmt`, `Sal_PaidAmt`, `Sal_FP` (full paid `Y`/`N`), `SAL_RETAMT`, `SAL_APaid`/`LPaid`, `SAL_CEXPER1..4`/`CEXAMT1..4`.
- `SalSubMst`: `SSM_CODE`, `SSM_SrNo`, `SSM_ITCODE`, `SSM_PCODE`, `SSM_Pcs`, `SSM_Cut`, `SSM_Mtr`, `SSM_Rate`, `SSM_Amt`, `SSM_Type`, `SSM_AVAT`, `SSM_AAMT`, `SSM_BATNO`, `SSM_EXPDT`, `SSM_MRP`, `SSM_CHNO`/`CHDT`.

---

### 4.2 Purchase / Inward Module

**Menu Path (`USER\MENU.TXT`)**: `Purchase / Inward Menu` (`mnuPurchse`) → Purchase Bill (`mnuPurBill`), Purchase Bill (Debit) (`mnuMPurchase`), Purchase Return (`mnuPurReturn`), General Purchase (`mnuGenPur`), Millgin Purchase (`mnuMLGPur`), Raw Material Inward (`mnuPSalBill`).

**Primary Forms & Input Fields**:
1. **`frmPurchase`** (181 controls — full domestic + import purchase entry)
   - **Header**: `cmbBook`, `txtPurNo`, `mskPurDt`, `mskPInvDt`, `txtMyNo`, `txtChNo`, `txtGRN`, `txtParty`, `txtConsign`, `txtBroker`, `txtDebitAc`, `txtCostCenter`, `txtCrDays`, `txtType`
   - **Item / Yarn / Store**: `cmbCompany`, `cmbGroup`, `cmbGrade`, `cmbStore`, `cmbUnit`, `cmbThickness`, `txtLotNo`, `txtEnds`, `txtTotCart`, `txtTotCops`, `txtTotQty`, `txtStockQty`, `txtStockAmt`
   - **Import / Currency (`framImp`, `framCurrency`)**: `txtCurrency`, `txtCurDollar`, `txtCurRate`, `txtCurRs`, `txtPenDollar`, `txtCustDuty`, `txtCustom`, `txtDuty`, `grdDuty`, `grdCur`
   - **Taxes & Charges**: `txtGrAmt`, `txtTotAmt`, `txtDPer`/`DAmt`, `txtDiscount`, `txtCPer`/`CAmt`, `txtBED`/`BEDAmt`, `txtAED`/`AEDAmt`, `txtECess`/`ECessAmt`, `txtShPer`/`ShAmt`, `txtVatRt`/`VatAmt`, `txtAddTax`/`AddTaxAmt`, `txtSalTax`/`SalTaxAmt`, `txtCSTPer`/`CstAmt`, `txtInsPer`/`InsAmt`, `txtOthAdd`, `txtCost_Rate`, `txtNetAmt`
   - **Mode**: `optTax`, `optRetail`, `optCST`, `optRs`, `optD`, `chkBackDate`, `chkOLDGrn`
   - **Actions**: `cmdNew`, `cmdEdit`, `cmdSave`, `cmdUpdate`, `cmdDelete`, `cmdConfirm`, `cmdSelect`, `cmdCancel`, `cmdExit`, `cmdClose`
2. **Variant Purchase / Procurement Forms**:
   - `frmPurRetail` (78 controls): Retail purchase with `cmdTDS` and `cmbMBillNo`.
   - `frmGeneral` (97 controls): General expense/service purchase (`txtAccount`, `txtSupplier`, `txtBillNo`, `txtDesc`, `txtSerI`/`Amt`, `txtSerII`/`Amt`, `txtGPNos`/`GPQty`/`GPAmt`, `cmbAutoJV`, `cmdTDS`, `chkFP`).
   - `frmMPurchaseSu` (72), `frmMPurchasePly` (94), `frmMPurchaseSh` (86), `frmPurMall` (97): Sector-specific purchases (`txtFreight`, `txtLoading`, `txtOctroi`, `txtPackChrg`, `txtFreeQty`, `txtDmgQty`, `lvwOrder`).
   - `frmPurchaseOrder` (60 controls): PO creation (`txtOrdNo`, `txtCrDays`, `txtPackQty`, `txtShQty`, `cmbGrade`, `cmbLotNo`, `chkOrder`) → `Pur_Ord_Mst` / `Pur_Ordr_Det`.
   - `frmMillInward` (57 controls), `frmJobInward` (55), `frmJobInward_New` (61), `frmGreyInward` (46): Gate/Mill/Job inward challan receipts feeding `InwardMst`, `Material_Rec_Mst`/`Det`, `GateEntryMst`/`Det`.

**Database Tables**: `SalesMst`/`SalSubMst` (`PUR*`, `RPT*`, `PURGEN`, `PURMIL`), `Pur_Ord_Mst`/`Det`, `GateEntryMst`/`Det`, `Material_Rec_Mst`/`Det`, `InwardMst`, `ChargesMst` (21 formula rows), `ChargesDet`, `PRSDep`.

---

### 4.3 Party Ledger, Cash/Bank, Adjustments & Outstanding Module

**Menu Path (`USER\MENU.TXT`)**: `Bank Menu` (`mnuBank`), `Cash Menu` (`mnuCash`), `Journal Entries Menu` (`mnuJrnEntries`), `Bill Adjustment Entry` (`mnuBillAdjust`), `Ledger` (`mnuLedger`), `Multiple Select Ledger` (`mnuMLSelLedger`), `ALL Ledger Menu` (`mnuAllLedger`), `Account Confirmation Ledger` (`mnuAccConfLedger`), `Receivable Payables Menu` (`mnuRecPay`), `Interest Calculation Menu` (`mnuIntCalc`), `Bank Reconsiliation` (`mnuBbkRec`).

**Voucher Entry Forms**:
- **`frmLedgerSh`** (145 controls — unified Bank/Cash Receipt & Payment voucher + auto-bill adjustment): `txtVNo`, `mskVDt`, `txtType`, `cmbLedger`, `txtParty`, `txtPBalance`, `txtCostCenter`, `txtSlipNo`, `txtAgent_No`, `txtNetAmt`, `txtDiff`, `txtDbTot`, `txtCRTot`, `txtIntPer`/`IntAmt`/`IntAcc`, `txtBShort`/`OShort`, `txtRDAmt`/`RDRs`, `txtQty`/`QtyAcc`, `txtVatPer`, `chkBrokerage`, `chkFull`, `chkMultiple`, `grd`, `lvwBill`, `grdBank`, `grdJV`, `cmdBankSlip`, `cmdRefAdjust`, `cmdCrChq`.
- **`frmKejriLedger`** (127 controls): Specialized variant with broker/dealer radio (`optBroker`, `optDealer`), slip tracking (`cmbSlip`, `txtSlipNo`), `cmdTDS`.
- **`frmJV`** (44 controls): Journal Voucher (`txtJVNo`, `mskJVDt`, `cmbJV`, `cmbAM`, `txtDB`, `txtCR`, `txtNar`, `txtTDS`, `txtVeh`, `txtWk`, `lvwAuto`, `optPur`/`optSales`, `cmdTDS`, `cmdJUp`).
- **`frmDCNote`** (47 controls): Debit / Credit Note (`txtVNo`, `mskVDt`, `cmbBook`, `cmbLedger`, `cmbParty`, `cmbTax`, `txtBillNo`, `txtAmount`, `txtTax`, `txtMemo`, `txtRemarks`).
- **`frmReceiptEnt`** (32 controls) & **`frmAdjust`** (26 controls): Receipt and bill-to-bill adjustment (`RecMst`).
- **`frmFinance`** (49 controls): Advance/cheque clearing finance entry (`mskChDt`, `mskClrDt`, `txtDays`, `txtIntRt`, `txtCDAmt`, `txtTCdAmt`, `txtTaxAmt`, `cmdFail`).
- **`frmTDSEntry`** (23 controls) & **`frmTdsRec`** (41 controls): TDS deduction & Form 16A quarterly register (`cmbSection`, `cmbTDS`, `txtAdvance`, `txtTDS`, `txtTDSAmt`, `txtAckNo`, `cmbQ`, `cmdForm16`).
- **`frmBankRec`** (47 controls) & **`frmNewBankRec`** (52 controls): Bank Reconciliation (`cmbBank`, `mskFrom`/`To`, `mskChDt`, `mskClrDt`, `txtOpening`, `txtDebit`, `txtCredit`, `txtBal`, `txtClrBal`, `txtClr`, `txtUnClr`, `optClear`/`optUnClear`/`optRecStmt`).

**Ledger & Outstanding View/Report Forms**:
- **`frmLedgerBook`** (50 controls) & **`frmNewLedgerBook`** (102 controls): Party statement with opening, `TXTDB`, `TXTCR`, `txtBal`, `txtFera` (difference), `txtDisAmt`, `txtLock`/`UnLock`, multi-tab views (`lvwBill`, `lvwDaily`, `lvwMonth`, `lvwItem`, `lvwJournal`, `lvwOrder`, `lvwJobWork`, `lvwEstimate`, `lvwDollar`, `chtParty`).
- **`frmAllLedgerBook`** (32 controls): Batch/group-wise all-party ledger (`optDetails`/`optSummary`, `optBrokerAll`/`Sel`, `chkPageWise`, `chkPageSum`).
- **`frmBillLedger`** (75 controls): Bill-by-bill matching and settlement ledger (`lvwBill`, `lvwReceipt`, `grdJV`, `txtTotBill`, `txtTotUnpaid`, `txtPaid`, `txtRemain`, `txtDiff`).
- **`frmOutStanding`** (62), **`frmOutStandingBook`** (66), **`frmNewOutStanding`** (86), **`frmAllOutstanding`** (64), **`frmOutStandingGeneral`** (23): Ageing, broker-wise, party-group-wise, area-wise, on-account, FIFO (`chkFifo`), bill-date vs due-date (`optBillDt`/`optDueDt`).
- **`frmInterest`** (49) & **`frmInterstAcc`** (76): Interest calculation (`txtIntRt`, `txtDays`, `txtAdd`, `txtIP`, `txtIR`, `cmdLoanInt`, `optDetail`/`optSummary`).

**Database Tables**: `LedgerMst` (14 cols), `LedgerSubMst` (16 cols), `AccLedger` (18 cols), `RecMst` (15 cols), `AdvMst`/`AdvSubMst`, `TDSMst`, `TdsAdjust`, `SLIPMST`, `BNKDep`, `BANKMST`, `Structure`.

---

### 4.4 Inventory / Stock & Textile Production Module

**Menu Path (`USER\MENU.TXT`)**: `Stock Report` (`mnuStkRpt`), `Yarn Consumption Report` (`mnuYarnConsRpt`), `Finish Grey Stock Report` (`mnuFinGreyStkRep`), `Weight Variation Report` (`mnuWVarRep`), `Khata Wise Stock Report` (`mnuKhStkRpt`), `Beam Report` (`mnuBeamRep`), `Taka Reports` (`mnuTakRep`), `Stock Taka/Weight Report` (`mnuStkTkWtRpt`), `Patia Entry` (`mnuPatiaEnt`), `Average Book Entry` (`mnuAverage`), `Receive Taka Entry` (`mnuRecTkEnt`), `Slip Entry` (`mnuPackSlip`), `Job Work Menu` (`mnuJobWork`).

**Primary Forms & Input Fields**:
- **`frmItem`** (120 controls): Item master & opening/batch stock (`txtItem`, `cmbCategory`, `cmbItGroup`, `cmbUnit`, `cmbRaw`, `txtColor`, `txtSize`, `txtMRP`, `txtQty`, `chkBlock`, `chkNonStock`, sub-tabs `grdBatch`, `grdCut`, `grdFin`).
- **`frmStock`** (92 controls): Taka-level grey cloth stock (`txtTkNo`, `cmbKhata`, `cmbItem`, `txtFoldMtr`, `txtWeight`, `txtAvgWt`, `txtWtVar`, `txtPallu`, `txtIssTk`/`Mtr`/`Wt`, `txtRecTk`/`Mtr`/`Wt`, `txtStkTk`/`Mtr`/`Wt`, `chkOpening`, `chkIssue`, `cmdWtSet`, `cmdStkUpd`, `cmdTrf`).
- **`frmStockStatus`** (37 controls): Live stock balance dashboard (`cmbCompany`, `cmbGroup`, `cmbDep`, `cmbMerge`, `cmbUnit`, `txtOpTotal`, `txtInvTot`, `txtOutTot`, `txtClQty`, `txtBal`, `txtClrBal`, `optItWise`/`optLot`/`optDep`/`optMerge`/`optEstimate`).
- **`frmClosingStock`** (20 controls) & **`frmClosingEnt`** (28 controls): Period-end closing stock valuation (`optRaw`, `optWIP`, `optFin`, `txtTotQty`, `txtActQty`, `txtAmt`, `mskDate`).
- **`frmItemSummary`** (33 controls) & **`frmSalPurPartyItem`** (48 controls): Item/party stock & movement summaries (`optQty`/`optRate`/`optAmt`, `chkNegative`, `chkAvgRate`).
- **`frmJobStock`** (46 controls) & **`frmSareeStk`** (89 controls): Job-work yarn/cloth and saree stock tracking.
- **Textile Production & Dispatch Forms**:
  - `frmChallan` (108 controls — Grey/Taka delivery challan), `frmPChallan` (193 controls — Packing/Yarn delivery challan with `txtCart`, `txtCheese`, `txtGrWt`/`TrWt`/`NetWt`, `cmbSlip`, `cmbTrip`, `mnuGatePass`, `mnuForm402`/`403`), `frmRecChallan` (71 controls).
  - `frmBeamEntry` (38 controls) & `frmBeam` (78 controls): Beam loading, bhidan, shortage (`txtBeam`, `txtEnd`, `txtWeight`, `txtTotMtr`, `txtRecMtr`, `txtTotTaka`, `txtRecTaka`, `txtShortage`, `mskLoadDt`, `mskBhidanDt`, `chkOver`).
  - `frmAverage` (74 controls): Taka receiving & average weight (`txtTno`, `txtMtr`, `txtWgt`, `txtAvgWt`, `txtCut`, `txtPMtr`, `txtTMtr`, `cmbKarigar`, `cmbKhata`, `grdBeam`, `grdKarigar`).
  - `frmPackEnt` (209 controls, 44 menus): Yarn packing/carton entry with serial COM scale support (`MSComm1`, `MSComm2`, `txtGrWt`, `txtTrWt`, `txtNetWt`, `txtPlTube`, `txtPpTube`, `txtCops`, `cmbGrade`, `cmbLotNo`, `cmbShade`, `cmbMerge`).
  - `frmBarCode` (96 controls): Barcode sticker generation & pricing (`txtBarCodeNo`, `txtMRP`, `txtSalRt`, `txtCost`, `txtPer`, `PLUSBARCD`).
  - `frmTakaRep` (53 controls): Taka/machine/monthly production & shortage reports.
  - **Patia Weaving Register** (`PatiaMst`, **39,759 live rows** in `patiya2026.mdb`): Daily loom meter tracking (`P_Month`, `P_KarCode`, `P_LOOMNO`, `P_DT`, `P_Mtr`, `P_BMtr`, `P_ITCODE`, `P_EffectDt`). Selection filter sample (`SelectionFormula.txt`): `({PatiaMst.P_Mtr}<>0 or {PatiaMst.P_BMtr}<> 0) and {PatiaMst.P_Month}=3 and {PatiaMst.P_Dt} IN 16 TO 31`.

**Database Tables**: `ItemMst` (52 cols), `StockMst` (36 cols), `CLOSINGSTOCKMST`, `ClosingEnt`, `OPITEMMST`, `Opening`, `adjuststock`, `RawFin`, `ChallanMst`/`SubMst`, `BeamMst`, `BeamEntry`, `TakaMst`/`SubMst`/`Det`, `PackingMst`, `PatiaMst`, `IssueMst`/`Det`, `IssueRetMst`/`Det`, `jobMst`/`DetMst`/`JobRetMst`/`Det`.

---

### 4.5 Daybook, Registers & Financial Statements Module

**Menu Path (`USER\MENU.TXT`)**: `Account Summaries Menu` (`mnuAccSummary`) → Daily Balances (`mnuDailyBal`), Daily Summary (`mnuDailySumm`), Monthly Summary (`mnuMonthSum`), Consolidated Summary (`mnuConSolSumm`), Expense Summary (`mnuExpSumm`); `Cash Book` (`mnuCashBook`), `Bank Book` (`mnuBankBook`); `Register Menu` (`mnuReg`); `Balance Sheet` (`mnuBalance`), `Trial Balance Menu` (`mnuTrial`), `Trading And Profit Loss Account Menu` (`mnuTrading`).

**Primary Forms & Input Fields**:
- **`frmDaily`** (18 controls — Daily Balance / Daybook View): `txtOpBal`, `TXTDB`, `TXTCR`, `txtCloBal`, `txtFera` (DB−CR diff), `optMonth`, `lvw`, `lblLedger`, `lblTitle`, `cmdPreview`, `cmdPrint`.
- **DayBook Audit/Transaction Staging** (**Observed in `NEWTECH.exe` UTF-16LE SQL**; table likely resides in password-protected `REPORT.mdb` — **Unknown** exact DDL until unlocked):
  - Columns observed from SQL `INSERT`/`ALTER`: `DB_DATE`, `DB_TYPE`, `DB_PNAME`, `DB_DR`, `DB_CR`, `DB_CompName`, `DB_Action`, `DB_Typ` (`'FAS'`, `'MAIL'`, or other), `DB_RefNo`, `DB_ReasonText`.
- **`frmBook`** (29 controls — Cash / Bank / Sales / Purchase Day Book): `optBank`, `optBook`, `optSales`, `optPurchase`, `optGeneral`, `optOther`, `cmbBook`, `chkDrCr`, `chkBothDbCr`, `chkBrkUp`, `chkExport`.
- **`frmUserLedgerBook`** (21 controls): User-wise daybook / entry log (`tabUser`, `mskFrom`/`To`, `txtPgTot`).
- **`frmSalesRegister`** (55 controls) & **`frmNewSalesRegister`** (62 controls): Multi-filter Sales/Purchase/Return registers (`optSales`/`Purchase`/`SalRet`/`PurRet`/`SalPurBoth`, `optDetails`/`Summary`, `optInvDt`/`RecDt`, `chkVatWise`, `chkMonth`, `chkYear`, `chkEReturn`, `lstBook`, `lstParty`, `lstBroker`, `lstGroup`, `lstItCode`, `lstShade`, `lstCity`, `lstArea`, `lstFormType`).
- **`frmTrialBal`** (28 controls): `lstGroup`, `chkOpening`, `chkClosing`, `chkClBal`, `chkBroker`, `chkAllComp`, `optDetail`/`optSummary`.
- **`frmProfitLoss`** (16 controls) & **`frmNewProfitLoss`** (17 controls): `OptTr` (Trading A/c), `optPL` (P&L A/c), `optBoth`, `grd`, `cmdExport`.
- **`frmBalSheet`** (32 controls): `grd`, `grdOPN`, `TXTDR`, `TXTCR`, `TLOP`/`TROP` (opening totals), `TLCL`/`TRCL`/`TBLCL`/`TBRCL` (closing totals), `chkGroup`, `chkGrpTotal`, `chkOpFormat`, `chkAllComp`, `chkJU` (Jama/Udhar).
- **Other Registers**: `frmReceiptRegister` (39), `frmPackingRegister` (69), `frmBarCodeRegister` (45).

---

### 4.6 GST, VAT, CST, Excise/CENVAT & TDS Reports Module

**Menu Path (`USER\MENU.TXT`)**: `VAT Report Menu` (`mnuCenrpt`) → Form-201B Purchase (`mnuInvRegYarn`), Form-201A Sales (`mnuOutRegYarnSold`), Form-201C Inventory (`mnuER3`), Form-201 Monthly Return (`mnuPartII`), VAT Computation (`mnuESCRep`), Credit/Debit VAT Register (`mnuSalTxDet`); `CST Register Menu` (`mnuCstMenu`); `TDS Register Form 16A` (`mnuTDSReg`); `Service Tax Report` (`mnuSerTaxReport`); `Excise Report` (`mnuExciseReport`).

**Primary Forms & Input Fields**:
- **`frmTaxReport`** (47 controls): `mskFrom`/`To`, `cmbRetTax`, `cmbSelection`, `lstBook`, `txtPartyCode`, `opt201A`, `opt201B`, `opt201C`, `optReturn`, `optVat`, `optVatCredit`, `optVatDebit`, `optCST`, `optCstPurchase`, `optCSTSales`, `optCSTCredit`, `optCSTDebit`, `optInvDt`/`optRecDt`, `chkEReturn`, `chkStkTrf`, `chkTaxSetup`.
- **`frmTaxFormReport`** (37 controls): Statutory form tracker (`optCForm`, `optHForm`, `optOther`, `optPending`, `optClear`, `OPTALL`, `optSales`/`optPurchase`).
- **`frmCForm`** (42 controls): C-Form/H-Form entry & sent/unsent report (`txtCForm`, `txtCNo`, `mskDate`, `cmbStatus`, `txtDebit`, `txtSelAmt`, `txtSelRec`, `cmdSave`).
- **`frmOpeningDuty`** (29 controls): Opening CENVAT/Excise duty balance (`txtBED`, `txtSED`, `txtAED`, `txtNCCD`, `txtECess`, `txtSH`, `mskDate`).
- **`frmTDSMst`** (27 controls): TDS section setup (`txtCode`, `txtSection`, `txtName`, `cmbType`, `txtTDS`, `txtSurPer`, `txtCess`).

**GST / VAT Print & Export Artifacts**:
- **Crystal Reports**:
  - `Report\YCenBill GST.rpt` (151,933 bytes) & `Report\YCenBill GST FORMAT.rpt` (132,354 bytes) — bind to `SalesMst`, `SalSubMst`, `PartyMst`, `ItemMst` (including `P_GSTNo`, `SAL_NCCD`/`NCCDAMT`, `SAL_TXVAT`/`TXAMT`, `SAL_BF1..4*`).
  - `Report\MUMPLYVATHSN.RPT` (141,318 bytes) — HSN-wise VAT/tax summary.
  - `Report\ACCVATBILLWISE.rpt`, `Report\ACCVATMONTH.rpt`, `Report\cenvat1..6.rpt`, `Report\cenvatmonth.rpt`.
- **Excel Statutory Templates (`D:\NIFO19\vat\`)**:
  - `VAT_RET_201_Monthly.xls` — Monthly VAT return (Turnover → Exemptions → Net Taxable → Output Tax → Input Tax Credit → Net Payable / Interest / Penalty).
  - `VAT_RET_201A_5000_Monthly_new.xls` — Sales invoice schedule with HSN (≤8 digits), R.C. No. (≤15 digits), Value, Tax, Additional Tax.
  - `VAT_RET_201B_5000_Monthly_new.xls` — Purchase invoice schedule with HSN, Seller RC No., Value, Tax, Additional Tax.
  - `VAT_RET_201C_Monthly.xls` — Commodity-wise HSN inventory movement (Opening, Incoming, Outgoing, Closing Qty & Value).
  - `VAT_RET_205_Yearly.xls` & `VAT_RET_205A_Yearly.xls` — Annual VAT return & commodity master.
  - `CST_RET_FORM_3B_NEW.xls` — Central Sales Tax Form 3B (Sec 8(1), 8(2)/8(2A), Form C/E-I/E-II/F/H/I, Sec 6A branch transfers).
  - `purchase_details_500.xls`, `sales_details_500.xls`.

---

### 4.7 Key Master & Utility Forms

| Form | Controls | Key Fields / Purpose |
| :--- | ---: | :--- |
| `frmParty` / `frmOnlyPartyMst` | 122 / 55 | `PartyMst` (66 cols): office/factory addresses, `P_PANo`, `P_GSTNo`, `P_CSTNo`, `P_CenExNo`, `P_SerTaxNo`, `P_GrCode`, `P_BrCode`, `P_Opening`, `P_Balance`, `P_CrDay`, `P_CrLimit`, `P_DISCOUNT`, `P_INTPER`, `P_RATIO`, monthly buckets `P_JAN`..`P_DEC`. |
| `frmGroup` | 38 | `GroupMst` (Chart of Accounts — 30 rows, `Gr_DefType`, `Gr_Primary`, `Gr_MainGroup`, `GR_GPNP`). |
| `frmCategory` | 40 | `CategoryMst` (`txtVatPer`, `txtWhPer`, `chkTax`, `chkDisQty`, `chkDisRs`). |
| `frmUnit` | 28 | `UnitMst` (`1=KGS.`, `2=MTR.`, `3=LTR.`, `4=PCS.`). |
| `frmBroker` | 43 | `BrokerMst` (`txtCrDays`, `txtBudget`, `txtAvgSales`, `txtAvgCol`, `cmbOrdDay`/`PayDay`). |
| `frmKhataMst` | 28 | `KhataMst` (weaving unit/department loom range `Kh_From`..`Kh_To`). |
| `frmKarigar` | 64 | `KarigarMst` (33 rows — worker wages `Kar_PerDay`/`Kar_Salary`, `txtUpad`, photo/ID proof). |
| `frmCompany` / `frmNewCompany` | 69 / 79 | Company setup, FY `mskFrom`/`To`, tax numbers (`lblGstNo`, `lblCstNo`, `lblPANo`, `lblCentral`, `lblLicNo`). |
| `frmBookSetup` | 35 | Voucher series numbering (`txtPrefix`, `txtPostFix`, `txtLength`, `txtSample`). |
| `frmYearEnd` / `frmCloseYear` | 63 / 34 | Financial year close, transfer opening balances, pending bills, stock, beams, orders. |
| `frmUtility` / `frmSync` | 41 / 52 | Missing voucher scan (`cmdMissing`, `cmdVMissing`), bulk book/party remap, DB lock/unlock, replica sync. |
| `frmLogIn` / `frmPassword` | 24 / 27 | Auth login (`txtUserName`, `txtPassword`, remote server/FTP controls) and report period/date-range gate (`frmPassword`). |

---

## 5. Exact Calculation Formulas

### 5.1 Sales / Purchase Line-Item Formulas

| Metric | Formula | Evidence / Classification |
| :--- | :--- | :--- |
| Line Amount (Grey / Cloth Sales) | `SSM_Amt = ROUND(SSM_Cut × SSM_Rate)` *(where `SSM_Pcs` = Taka count, `SSM_Cut` = Total meters, `SSM_Mtr = 0`)* | **Observed & Verified** (`AllComp.mdb` `SalSubMst`, e.g., `6408.25 × 17.6 = 112785.2 → 112785`). |
| Line Amount (Yarn Purchase) | `SSM_Amt = ROUND(SSM_Mtr × SSM_Rate)` *(where `SSM_Mtr` = Weight in kg)* | **Observed & Verified** (`AllComp.mdb` `SalSubMst`, `PUR4`). |
| Line Amount (Rate × Qty + 60-Unit Pack) | `SSM_Amt = (SSM_Mtr × SSM_Rate) + (VAL(SSM_CHDT) × 60)` | **Observed** (`NEWTECH.exe` UTF-16LE SQL `UPDATE SALSUBMST`). |
| Discounted Unit Rate | `EffRate = SSM_Rate - (SSM_Rate × 0.01 × VAL(SSM_EXPDT))` | **Observed** (`NEWTECH.exe` UTF-16LE SQL `SELECT`). |
| Header Discount Amount | `Sal_DisAmt = ROUND(Sal_Amt × Sal_DisRt / 100, 0)` | **Observed** (`cenbill.rpt`: `{SalesMst.Sal_Amt}*0.01*{SalesMst.Sal_Disrt}`, `prithsalpurgen.rpt`). |
| Header Brokerage Amount | `BrAmt = Sal_Amt × 0.01 × Sal_End` | **Observed** (`cenbill.rpt`: `{SalesMst.Sal_Amt}*0.01*{SalesMst.Sal_end}`). |
| Non-GST Discount-Only Bill (`SAL1PP`) | `Sal_NetAmt = ROUND(Sal_Amt × (1 - Sal_DisRt / 100))` | **Observed & Verified** (`AllComp.mdb`: `20287.08 × 0.94 = 19069.855 → 19070`). |
| Excise Subtotal (Legacy `cenbill.rpt`) | `BillSub = Sal_Amt - DisAmt - BrAmt + Sal_AddRt` | **Observed** (`cenbill.rpt`). |
| Tax-Inclusive Reverse Tax Extract (`SalSubMst`) | 4% VAT + 1% AddTax (`1.05`): `VAT = (SSM_AMT / 1.05) × 0.04`, `AddTax = (SSM_AMT / 1.05) × 0.01`<br>12.5% VAT + 2.5% AddTax (`1.15`): `VAT = (SSM_AMT / 1.15) × 0.125`, `AddTax = (SSM_AMT / 1.15) × 0.025` | **Observed** (`NEWTECH.exe` UTF-16LE SQL `UPDATE SalSubMst`). |

### 5.2 Production GST Invoice Formulas (Verified on `AllComp.mdb` — 52/53 exact within ₹1)

| `Sal_Type` | GST Rate Split | Legacy Column Mapping | Verified Formula |
| :--- | :--- | :--- | :--- |
| **`SAL1`** (Sales — 5% GST) | SGST **2.5%** + CGST **2.5%** | `SAL_NCCD` = `2.5`, `SAL_NCCDAMT` = SGST<br>`SAL_TXVAT` = `2.5`, `SAL_TXAMT` = CGST<br>`Sal_DisAmt` = mirrors SGST (**not subtracted**) | `SGST = ROUND(Sal_Amt × 2.5 / 100)`<br>`CGST = ROUND(Sal_Amt × 2.5 / 100)`<br>`Sal_NetAmt = Sal_Amt + SAL_NCCDAMT + SAL_TXAMT` |
| **`SAL1P`** (Sales Variant — 5% GST) | SGST **2.5%** + CGST **2.5%** | `SAL_NCCD` = `2.5`, `SAL_NCCDAMT` = SGST<br>`SAL_TXVAT` = `2.5`, `SAL_TXAMT` = `0`<br>`Sal_DisAmt` = holds CGST | `Sal_NetAmt = Sal_Amt + SAL_NCCDAMT + Sal_DisAmt` |
| **`PUR4`** (Purchase — 12% GST) | CGST **6%** + SGST **6%** | `SAL_TXVAT` = `6`, `SAL_TXAMT` = CGST<br>`Sal_DisAmt` = holds SGST | `CGST = ROUND(Sal_Amt × 6 / 100)`<br>`SGST = ROUND(Sal_Amt × 6 / 100)`<br>`Sal_NetAmt = -(Sal_Amt + SAL_TXAMT + Sal_DisAmt)` *(stored negative)* |
| **`SAL1PP`** (Memo / Non-GST) | 0% GST, `Sal_DisRt` % discount | `Sal_DisRt` = discount % | `Sal_NetAmt = ROUND(Sal_Amt × (1 - Sal_DisRt / 100))` |

*(Single rounding anomaly observed across 53 rows: 1 `PUR4` row had `106142.07 + 6369 + 6369 = 118880.07` stored as `-118879`, a ₹1.07 difference.)*

### 5.3 Legacy Tax, Excise & Import Duty Engine (`ChargesMst` Table — **Observed Verbatim**)

Variables: `G` = Gross Assessable Value, `P{id}` = Percentage rate for charge `Chg_Id`, `A{id}` = Computed Amount for charge `Chg_Id`.

| `Chg_Id` | Name | Scope | Sign | Exact Formula (`ChargesMst.Exp`) |
| ---: | :--- | :--- | :---: | :--- |
| 1 | `BED` (Basic Excise Duty) | Local | `+` | `G * P1 / 100` |
| 2 | `AED` (Addl. Excise Duty) | Local | `+` | *(manual / rate-based)* |
| 3 | `NCCD` | Local | `+` | `G * P3 / 100` |
| 4 | `ED CESS` | Local | `+` | `( A1 + A2 + A3 ) * P4 / 100` |
| 5 | `S & H CESS` | Local | `+` | `( A1 + A2 + A3 ) * P5 / 100` |
| 6 | `CST` (Central Sales Tax) | Local | `+` | `( G + A1 + A2 + A3 + A4 + A5 + A8 + A10 ) * P6 / 100` |
| 7 | `FREIGHT` | Local | `+` | *(flat amount)* |
| 8 | `OTHERS` | Local | `+` | *(flat amount)* |
| 9 | `INSURANCE` | Local | `+` | *(flat amount)* |
| 10 | `DISCOUNT` | Local | `-` | *(flat amount; stored signed/subtracted)* |
| 11 | `VAT` | Local | `+` | `( G + A1 + A2 + A3 + A4 + A5 + A7 + A8 + A10 ) * P11 / 100` |
| 12 | `CUSTOM DUTY` | Import | `+` | `( G * P12 ) / 100` |
| 13 | `N.C.C.D` | Import | `+` | `( ( G + A12 ) * P13 ) / 100` |
| 14 | `EXCISE DUTY ON TOTAL VALUE` | Import | `+` | `( ( G + A12 + A13 ) * P14 ) / 100` |
| 15 | `CESS` | Import | `+` | `( ( G + A12 ) * P15 ) / 100` |
| 16 | `EDUCATIONAL CESS ON CVD1` | Import | `+` | `( ( A14 + A15 ) * P17 ) / 100` ⚠️ *(references `P17`)* |
| 17 | `EDUCATIONAL CESS ON CVD2` | Import | `+` | `( ( A14 + A15 ) * P16 ) / 100` ⚠️ *(references `P16` — swapped with row 16)* |
| 18 | `CUSTOME CESS1` | Import | `+` | `( A12 + A13 + A14 + A15 + A16 + A17 ) * P18 / 100` |
| 19 | `CUSTOME CESS2` | Import | `+` | `( A12 + A13 + A14 + A15 + A16 + A17 ) * P19 / 100` *(default `Amount=19`)* |
| 20 | `ADDL. DUTY` | Import | `+` | `( G + A12 + A13 + A14 + A15 + A16 + A17 + A18 + A19 ) * P20 / 100` |
| 21 | `P & F CHARGES` | Both | *(blank)* | *(flat amount)* |

**Additional VAT / Excise SQL Formulas (Observed in `NEWTECH.exe` & `.rpt`)**:
- `SAL_BEDAMT = FORMAT(SAL_AMT * 0.01 * SAL_BED, '#0.00')`
- `SAL_BF2AMT = FORMAT(SAL_NETAMT / 1.05, '#0.00')` *(reverse base for 5% slab)*
- `SAL_BF2VATAMT = FORMAT(SAL_BF2AMT * SAL_BF2VAT * 0.01, '#0.00')`
- `SAL_BF2TAXAMT = FORMAT(SAL_BF2AMT * SAL_BF2TAX * 0.01, '#0.00')`
- `VAT` (legacy `SAL_F1` formula): `((VAL(SAL_F2) * SAL_TOTWEIGHT) + SAL_F6 + SAL_AMT + VAL(SAL_F3) + VAL(SAL_F4)) * VAL(SAL_F1) * 0.01`
- `bcenvat4.rpt`: `ED_CESS + SH_CESS = ({@BED} + {@SED}) * 0.01 * 15` (and `16%`/`8%` excise slabs)
- **VAT Return 201 (`VAT_RET_201_Monthly.xls`)**:
  - `Net Taxable Turnover (05) = Net Turnover (03) - Exemptions/Deductions (04)`
  - `Total Input Tax Credit (13) = Brought Forward Credit (11) + Current Admissible Credit (12)`
  - `Net Tax Payable = Output Tax (17) - Net Tax Credit (18.3) - CST Adjustment (21) + Interest (23.2) + Penalty (23.3)`
- **CST Form 3B (`CST_RET_FORM_3B_NEW.xls`)**:
  - `Net Taxable Inter-State Sales (04) = Gross Turnover (01) - Local/Export/Sec 8A(1)(b)/Freight/Exempt/Sec 6(2)/6(3)/8(6)`
  - `Closing Deferral Ceiling = Opening Ceiling - Tax Deferred for Period`

### 5.4 Party Ledger, Outstanding & Interest Formulas

| Metric | Formula | Evidence / Classification |
| :--- | :--- | :--- |
| Running Ledger Balance | `Bal = SUM(Led_Amount)` *(if `< 0` → `ABS(Bal) + " CR"`, else `Bal + " DB"`)* | **Observed & Verified** (`NEWTECH.exe` SQL, `AllComp.mdb` `SUM=0` across all 7 `Led_Type` groups). |
| Merge Ledger Running Balance | `nyear = nyear + L_DB - L_CR` *(reset when party changes)* | **Observed** (`mergeledger.rpt`). |
| Due Date | `Sal_DueDate = DATEADD('d', Sal_CrDay, Sal_InvDt)` | **Observed** (`NEWTECH.exe` SQL). |
| Bill Paid Amount (`RecMst` rollup) | `Sal_PaidAmt = SUM(Rec_Amt)` where `Rec_BillNo = SAL_CODE AND Rec_BType = SAL_TYPE` *(+ `Rec_PCode = SAL_PCODE` when `LEFT(Rec_BType,3) = 'PUR'`)* | **Observed** (`NEWTECH.exe` SQL `UPDATE RECMST, SALESMST`). |
| Bill Return / Adjustment Rollup | `SAL_RETAMT += REC_AMT` (`LEFT(REC_VTYPE,3)='RET'`); `SAL_APAID += ABS(REC_AMT)` (`JOURNL`/`CRNOTE`/`DBNOTE` `< 0`); `SAL_LPAID += ABS(REC_AMT)` (`> 0`) | **Observed** (`NEWTECH.exe` SQL). |
| Bill Pending / Outstanding | `Pending = ABS(Sal_NetAmt) - SUM(Rec_Amt)` *(or `ABS(Sal_NetAmt) - Sal_PaidAmt`)* | **Observed** (`NEWTECH.exe` SQL, `BRPOut.rpt`, `pumout.rpt`). |
| Unadjusted Voucher Balance | `Unadj = VoucherAmt - (Direct_Rec + Ref_Rec + Note_TDS_Rec + BnkRet_Rec)` | **Observed** (`NEWTECH.exe` SQL `UNADJUST_QRY`). |
| Overdue Days | `OverdueDays = DATEDIFF('d', Sal_InvDt, AsOfDate)` *(or `Sal_DueDate`)* | **Observed** (`NEWTECH.exe` SQL). |
| Per-Day Interest (@24% p.a.) | `IntPerDay = Sal_NetAmt × 0.24 / 365` | **Observed** (`bsalbill.rpt`, `exsalbill.rpt`, `lumshsalbill1.rpt`, `mobshsalbill.rpt`). |
| Configurable Slab Interest | Rate lookup from `Structure.Day_Interest` (`FrD`..`ToD` days, `CAT_ID`) or `PartyMst.P_INTPER` | **Observed** (`NEWTECH.exe` SQL + `Structure` table schema). |

### 5.5 Inventory / Stock & Textile Production Formulas

| Metric | Formula | Evidence / Classification |
| :--- | :--- | :--- |
| Live Running Stock (`ItemMst.I_RQty`) | `ClosingStock = I_Qty + SUM(PUR*, RET*) - SUM(SAL*, RPT*)` *(excluding book types ending in `P`, e.g., `SAL1P`)* | **Observed** (`NEWTECH.exe` SQL, `clstock.rpt`, `clstock1.rpt`). |
| Closing Stock Valuation | `StockValue = ClosingQty × ItemMst.I_PRate` *(purchase rate)* | **Observed** (`clstock.rpt`, `clstock1.rpt`, `clstock2.rpt`). |
| Daily Stock Movement (`mumdailystkdate.rpt`) | `ClosingWt = OpeningWt + SUM(PUR_Wt) - SUM(SAL_Wt)`<br>`ClosingQty = OpeningQty + SUM(PUR_Qty) - SUM(SAL_Qty)` | **Observed** (`mumdailystkdate.rpt`). |
| Taka / Roll Stock (`stocktaka` view) | `StkQty = SUM(stk_mtr - stk_f1)` where `stk_mtr - stk_f1 <> 0`, `StkTaka = COUNT(stk_tno)` | **Observed** (`LOOMS.mdb` view `stocktaka`). |
| Yarn / Warp Packing Net Stock | `BalWt = SUM(PK_NetWt - PK_F1)` *(if `PK_NetWt = 0`, uses `PK_PPTube`)* | **Observed** (`NEWTECH.exe` SQL `PackingMst`). |
| Beam Shortage % | `B_Shortage = ((B_TotMtr - B_OpMtr - B_RecMtr) / IIF(B_TotMtr = 0, 1, B_TotMtr)) × 100` | **Observed** (`NEWTECH.exe` SQL `UPDATE BEAMMST`). |
| Average Weight per Meter / Taka | `AvgWt = SUM(CSM_TMtr) / IIF(SUM(CSM_TWeight) = 0, 1, SUM(CSM_TWeight))` | **Observed** (`NEWTECH.exe` SQL). |
| Karigar Weaving Salary | `Salary = SUM(TakaSubMst.TSM_Mtr) × BeamMst.B_ItRate` *(variant: `TSM_Mtr × ItemMst.I_SSalTax`)* | **Observed** (`karsalary.rpt`, `karsalaryitem.rpt`). |
| Raw-to-Finished Cost Update | `I_SRate = I_PNet - (I_PNet × 0.01 × LAB_SALPER)`<br>`I_PRate = I_PNet - (I_PNet × 0.01 × LAB_PURPER)` | **Observed** (`NEWTECH.exe` SQL `UPDATE ITEMMST, LABOURMST`). |
| Net Rate Excluding Tax (`Inward` valuation) | `InwardRate = ABS((SSM_AMT - VAL(SSM_BATNO) - SSM_AAMT) / SSM_MTR)` | **Observed** (`NEWTECH.exe` SQL `SalSubMst`). |
| Unit Conversion (60-unit / Box / Yarn) | Observed `× 60` and `÷ 60` factors in `POPDA` view and `SALSUBMST` SQL | **Observed** (`patiya2026.mdb` `POPDA` view). |

---

## 6. Reference Codes & Chart of Accounts

### 6.1 Standard Transaction Type Codes (`Sal_Type`, `L_Type`, `Led_Type`, `LSM_Type`)

| Prefix / Code | Meaning | Posting Sign |
| :--- | :--- | :--- |
| `SAL*` (e.g. `SAL1`, `SALGEN`, `SALCHLN`) | Sales Invoice / General Sales / Challan | `Sal_NetAmt > 0`, Stock `-` |
| `SAL*P` / `SAL*PP` (e.g. `SAL1P`, `SAL1PP`) | Memo / Proforma / Discount-only Sales *(excluded from `I_RQty` updates via `NOT LIKE '%P'`)* | Not posted to final `AccLedger` (`AllComp.mdb`) |
| `RET*` (e.g. `RETSAL`) | Sales Return (Credit Note) | Stock `+` |
| `PUR*` (e.g. `PUR4`, `PURGEN`, `PURMIL`, `PURCHLN`) | Purchase Bill / General Purchase / Millgin Purchase | `Sal_NetAmt < 0`, Stock `+` |
| `RPT*` (e.g. `RETPUR`) | Purchase Return (Debit Note) | Stock `-` |
| `BNKRCT` / `ABNKRCT` | Bank Receipt / Advance Bank Receipt | Double-entry (`SUM = 0`) |
| `BNKPMT` / `ABNKPMT` / `BNKRET` | Bank Payment / Advance / Cheque Return | Double-entry (`SUM = 0`) |
| `CASPMT` / `CASRCT` | Cash Payment / Receipt | Double-entry (`SUM = 0`) |
| `JOURNL` / `JV` / `MJOURNL` | Journal Voucher (Single / Multi-Credit) | Double-entry (`SUM = 0`) |
| `DBNOTE` / `CRNOTE` | Debit Note / Credit Note | Double-entry (`SUM = 0`) |
| `TDS` / `VAT` / `EXCISE` | Statutory Tax Vouchers | Double-entry (`SUM = 0`) |
| `OPNBAL` / `PRFLOS` | Opening Balance / Year-End Profit & Loss Transfer | Double-entry (`SUM = 0`) |

### 6.2 Chart of Accounts (`patiya2026.mdb` → `GroupMst`, 30 rows)

| `Gr_Code` | Account Group | Default | Primary | Parent | `GR_GPNP` |
| ---: | :--- | :---: | :---: | ---: | :--- |
| 1 | Bank Accounts | D | N | 5 | — |
| 2 | Bank o/d Accounts | C | N | 15 | — |
| 3 | Capital Account | C | Y | 0 | — |
| 4 | Cash-In-Hand | D | N | 5 | — |
| 5 | Current Assets | D | Y | 0 | — |
| 6 | Current Liabilities | C | Y | 0 | — |
| 7 | Duties & Taxes | D | N | 6 | — |
| 8 | Expenses (Direct/Mfr.) | D | N | 21 | GROSS EXPENSE |
| 9 | Expenses (Indirect/Non Opr.) | D | N | 21 | NET EXPENSE |
| 10 | Fixed Assets | D | Y | 0 | — |
| 11 | Income (Direct/Opr.) | C | N | 21 | GROSS INCOME |
| 12 | Income (Indirect/Non Opr.) | C | N | 21 | NET INCOME |
| 13 | Investments | D | Y | 0 | — |
| 14 | Loans & Advances (Asset) | D | N | 5 | — |
| 15 | Loans (Liability) | C | Y | 0 | — |
| 16 | Pre-Operative Expenses | D | Y | 0 | — |
| 17 | Profit & Loss | D | Y | 0 | — |
| 18 | Provisions / Expenses Payable | C | N | 6 | — |
| 19 | Purchase | D | N | 21 | GROSS INCOME |
| 20 | Reserves & Surplus | C | N | 3 | — |
| 21 | Revenue Accounts | C | Y | 0 | GROSS INCOME |
| 22 | Sale | C | N | 21 | GROSS INCOME |
| 23 | Secured Loans | C | N | 15 | — |
| 24 | Securities & Deposits | D | N | 5 | — |
| 25 | Stock-in-Hand | D | N | 5 | GROSS INCOME |
| 26 | Sundry Creditors | C | N | 6 | — |
| 27 | Sundry Debtors | D | N | 5 | — |
| 28 | Suspense Account | C | Y | 0 | — |
| 29 | Unsecured Loans | C | N | 15 | — |
| 35 | CLOSING STOCK | D | N | 6 | GROSS INCOME |

### 6.3 Key Saved Database Views (Observed)
- **`patiya2026.mdb`**: `POPDA`, `POREG`, `MILLVALUE`, `MatRecStk`, `MaxPORate`, `ReceiptJobQty`, `RecGateQty`, `RecMst1`, `ITEMTREE`, `CodeQuery`, `DEBITACC`, plus duplicate-check audit views (`DOUBLE IN SALESMST`, `DOUBLE IN SALESSUBMST`, `DUPLICATE LEDGERMST`, `DUPLICATE LEDGER SUB MST`).
- **`LOOMS.mdb`**: `VATCOMP` (`SAL_INVDT BETWEEN #04/01/2017# AND #03/31/2018#`), `SALES_ITEM`, `CHALLANDET`, `stocktaka`.

---

## 7. Remaining Unknowns & Recommended Next Steps

1. **Provide Passwords for `Main.Mdb` and `REPORT.mdb`** (and confirm if `Security.mdw` is required) to document:
   - User authentication & role-based `MENU`/`PERMISSION` tables in `Main.Mdb`.
   - Company registry (`COM_*` fields) and global flags.
   - Exact `DayBook` staging table DDL and saved report configuration tables in `REPORT.mdb`.
2. **UI Captions & Tab Order Verification**: Exact runtime label captions (as displayed on screen after `ACTSKIN4.OCX` skinning) and VB6 event-handler branching logic (e.g., exact rounding rule in `frmSales` / `frmPurchase` when `SAL_RFAMT` is populated, and exact `Structure` interest slab calculation) remain **static-inferred** — runtime observation of `NEWTECH.exe` or native decompilation of `modLoom`/`frmSales`/`frmPurchase` would confirm them completely.
3. **Observed Data Quirks to Preserve / Fix in Any Rewrite**:
   - `ChargesMst` rows 16 & 17 (`CVD1`/`CVD2`) swap `P17` and `P16`.
   - Legacy `SalesMst` columns (`SAL_NCCD*`, `SAL_TXVAT*`, `Sal_DisAmt`) are overloaded differently for `SAL1`, `SAL1P`, and `PUR4` GST invoices. Any modern rewrite should separate `cgst_rate`/`cgst_amt`, `sgst_rate`/`sgst_amt`, `igst_rate`/`igst_amt`, `hsn_code`, and `discount_amt` cleanly.
   - `PUR*` records store **negative** `Sal_NetAmt`, whereas `SAL*` records store **positive** `Sal_NetAmt`.
   - `patiya2026.mdb` `SalesMst` and `AccLedger` currently hold 0 transaction rows / 31 opening rows respectively, while `PatiaMst` holds 39,759 live rows; historical billing math was verified against `AllComp.mdb`.
