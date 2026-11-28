CREATE TABLE "Vaccination" (
    "id" SERIAL PRIMARY KEY,
    "petId" INTEGER NOT NULL,
    "vaccineKey" TEXT,
    "vaccineName" TEXT NOT NULL,
    "dateGiven" DATE NOT NULL,
    "nextDue" DATE,
    "vetName" TEXT,
    "notes" TEXT,
    CONSTRAINT "Vaccination_petId_fkey" FOREIGN KEY ("petId") REFERENCES "Pet"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "Vaccination_petId_dateGiven_idx" ON "Vaccination"("petId", "dateGiven");
