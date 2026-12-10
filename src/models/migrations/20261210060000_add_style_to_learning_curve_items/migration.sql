-- AlterTable
ALTER TABLE `LearningCurveItems` ADD COLUMN `maxCapacity` INTEGER NULL,
    ADD COLUMN `styleId` INTEGER NULL;

-- AddForeignKey
ALTER TABLE `LearningCurveItems` ADD CONSTRAINT `LearningCurveItems_styleId_fkey` FOREIGN KEY (`styleId`) REFERENCES `Style`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
