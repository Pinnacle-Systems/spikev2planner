import React, { useContext, useEffect, useState } from 'react'
import { DELETE, PLUS } from '../../../Inputs'
import { CapacityPlannerContext } from '../../CapacityPlanner'
import { toast } from 'react-toastify'
import { useGetStyleQuery, useLazyGetStyleByIdQuery } from '../../../redux/services/StyleMasterService'
import SearchableTableCellSelect from '../../../Basic/ReusabelComponents/SearchableTableCellSelect'
import StyleMaster from '../../../Basic/Components/StyleMaster'
import { findSegment, getLearningCurveRowPcs } from '../../helper'

export const LearningCurveInputGrid = ({ setLearningCurveItems, learningCurveItems, readOnly, lineItems, setLineItems, line, showStyle = false, available }) => {
    // Styles (name + max capacity) come from Style Master
    // refetchOnMountOrArgChange: the list is re-read every time the popup opens, so it is never stale
    const { data: styleData, isLoading: isStylesLoading, isError: isStylesError } = useGetStyleQuery(
        { searchParams: "" },
        { skip: !showStyle, refetchOnMountOrArgChange: true }
    )
    const styles = styleData?.data || []
    const stylesErrorMessage = (isStylesError || styleData?.statusCode === 1) ? "Unable to load styles. Please try again." : ""
    const stylesPlaceholder = isStylesLoading ? "Loading styles..." : "Select Style"
    const [fetchStyleById] = useLazyGetStyleByIdQuery()

    const getStyleOptions = (selectedStyleId) =>
        styles.filter(style => style.active || String(style.id) === String(selectedStyleId))

    const {
        currentOrder,
        orders,
        currentLine,
        currentSegmentKey,
    } = useContext(CapacityPlannerContext)

    const capacity = (line || currentLine)?.capacity || 0;

    // PCS = Max Capacity x Learning Curve (%) / 100, calculated per row and never more than what is still
    // unallocated for the order. With styles shown, the row's own Max Capacity (from Style Master) is used.
    // Without them (read-only views of older schedules) rows that have no Max Capacity use the line capacity.
    const fallbackCapacity = showStyle ? 0 : capacity;

    const syncLineItemsPcs = (totalPcs) => {
        if (setLineItems && currentLine?.id) {
            setLineItems(prev => {
                const rows = prev || [];
                // the strip being edited is flagged `isCurrent`; other strips of the order are never touched
                const flagged = rows.some(item => item.isCurrent);
                return rows.map(item =>
                    (flagged ? item.isCurrent : parseInt(item.id) === parseInt(currentLine.id))
                        ? { ...item, pcs: totalPcs }
                        : item
                );
            });
        }
    };

    const flaggedRows = (lineItems || []).some(item => item.isCurrent);
    const otherLinesPcs = (lineItems || [])
        .filter(i => flaggedRows ? !i.isCurrent : parseInt(i.id) !== parseInt(currentLine?.id))
        .reduce((sum, item) => sum + (parseFloat(item.pcs) || 0), 0);
    const orderQuantity = parseFloat(currentOrder?.quantity) || 0;
    // Qty this strip may still take: Original Qty - what the order's other strips already hold
    const maxAllowedPcs = available !== undefined
        ? Math.max(0, parseFloat(available) || 0)
        : Math.max(0, orderQuantity - otherLinesPcs);

    const totalFor = (items) => getLearningCurveRowPcs(items, maxAllowedPcs, fallbackCapacity).reduce((a, c) => a + c, 0);
    const uncappedTotalFor = (items) => getLearningCurveRowPcs(items, Infinity, fallbackCapacity).reduce((a, c) => a + c, 0);

    const applyItems = (previousItems, nextItems) => {
        const finalItems = nextItems;
        if (uncappedTotalFor(finalItems) > maxAllowedPcs && uncappedTotalFor(previousItems) <= maxAllowedPcs) {
            toast.info(maxAllowedPcs > 0
                ? `Pcs limited to the remaining quantity (${maxAllowedPcs}).`
                : "No quantity is left to allocate for this order.");
        }
        setLearningCurveItems(finalItems);
        syncLineItemsPcs(totalFor(finalItems));
    };

    useEffect(() => {
        const currentOrderIndex = orders.findIndex(o => parseInt(o.id) === parseInt(currentOrder?.id));
        let initialLearning = [{ percentage: 0 }];
        if (currentOrderIndex != -1 && currentSegmentKey) {
            // editing a saved / planned strip: load that strip's own days (a new allocation starts empty)
            const learning = findSegment(orders[currentOrderIndex], currentLine?.id, currentSegmentKey)?.learningCurveItems;
            if (learning && learning.length > 0) {
                initialLearning = learning;
            }
        }
        setLearningCurveItems(initialLearning);

        const initialTotalPcs = totalFor(initialLearning);
        if (initialTotalPcs > 0) {
            syncLineItemsPcs(initialTotalPcs);
        }
    }, []);

    function deleteGrid(index) {
        const items = learningCurveItems || [];
        applyItems(items, items.filter((_, i) => i !== index));
    }

    function addNewGrid() {
        setLearningCurveItems(prev =>
            [...prev,
            { percentage: 0 }]
        );
    }

    async function handleStyleChange(styleId, index) {
        let style = styles.find(s => String(s.id) === String(styleId));
        if (styleId !== "" && styleId != null && !style) {
            // Style was just created (list not refreshed yet): read it directly from Style Master
            try {
                style = (await fetchStyleById(styleId).unwrap())?.data;
            } catch (error) {
                style = undefined;
            }
        }
        const items = learningCurveItems || [];
        applyItems(items, items.map((item, i) =>
            i === index
                ? { ...item, styleId: style ? style.id : "", maxCapacity: style ? style.maxCapacity : "" }
                : item
        ));
    }

    function handleChange(value, index, field) {
        if (field === "percentage") {
            if (value !== "" && isNaN(value)) {
                return;
            }

            const numValue = value === "" ? 0 : parseFloat(value);
            if (numValue < 0) {
                return;
            }
            if (numValue > 100) {
                toast.warning("Learning Curve (%) must be between 0 and 100");
                return;
            }

            const items = learningCurveItems || [];
            applyItems(items, items.map((item, i) => (i === index ? { ...item, percentage: value } : item)));
        } else {
            setLearningCurveItems(prev => {
                const newItems = structuredClone(prev);
                newItems[index][field] = value;
                return newItems;
            });
        }
    }

    // Read-only views show the strip as it was saved
    const displayLimit = readOnly ? (parseFloat(line?.pcs) > 0 ? parseFloat(line.pcs) : Infinity) : maxAllowedPcs;
    const rowPcsList = getLearningCurveRowPcs(learningCurveItems, displayLimit, fallbackCapacity);
    const totalCurvePcs = rowPcsList.reduce((a, c) => a + c, 0);

    return (
        <div className={`w-full min-w-0 ${showStyle ? 'max-h-full' : 'max-h-52'} overflow-auto rounded-lg border border-slate-300 shadow-xs bg-white`}>
            <table className="w-full text-xs border-separate border-spacing-0 table-auto bg-white">
                <thead className='sticky top-0 z-10 bg-slate-100 shadow-[0_1px_0_0_rgba(203,213,225,1)]'>
                    <tr>
                        <th className="table-data py-2 w-10 text-center font-semibold text-slate-700 bg-slate-100 border-b border-slate-300">Day</th>
                        {showStyle && <>
                            <th className="table-data py-2 w-44 text-center font-semibold text-slate-700 bg-slate-100 border-b border-slate-300">Style</th>
                            <th className="table-data py-2 w-28 text-center font-semibold text-slate-700 bg-slate-100 border-b border-slate-300">Max Capacity</th>
                        </>}
                        <th className="table-data py-2 w-32 text-center font-semibold text-slate-700 bg-slate-100 border-b border-slate-300">Learning Curve (%)</th>
                        <th className="table-data py-2 w-24 text-right font-semibold text-slate-700 pr-2 bg-slate-100 border-b border-slate-300">Pcs</th>
                        {!readOnly &&
                            <th className="table-data w-10 p-0.5 text-center bg-slate-100 border-b border-slate-300">
                                <button
                                    type='button'
                                    className="p-1 rounded hover:bg-slate-200 text-slate-700 transition-colors"
                                    onClick={addNewGrid}
                                    title="Add Day"
                                >
                                    {PLUS}
                                </button>
                            </th>
                        }
                    </tr>
                </thead>
                <tbody className='divide-y divide-slate-100'>
                    {(learningCurveItems ? learningCurveItems : []).map((item, index) =>
                        <tr key={index} className="w-full hover:bg-slate-50">
                            <td className='table-data text-center text-slate-600 font-medium py-1 border-b border-slate-100'>
                                {index + 1}
                            </td>
                            {showStyle && <>
                                <td className='table-data p-1 border-b border-slate-100'>
                                    <div className={`h-7 rounded border border-slate-300 px-1 uppercase focus-within:ring-1 focus-within:ring-emerald-500 ${readOnly ? 'bg-slate-50' : 'bg-white'}`}>
                                        <SearchableTableCellSelect
                                            value={item?.styleId ?? ""}
                                            options={getStyleOptions(item?.styleId).map(style => ({ value: style.id, label: style.name }))}
                                            placeholder={stylesPlaceholder}
                                            loading={isStylesLoading}
                                            errorMessage={stylesErrorMessage}
                                            emptyMessage="No styles available"
                                            disabled={readOnly}
                                            portal
                                            childComponent={StyleMaster}
                                            addNewLabel="+ Add New Style"
                                            onChange={(nextValue) => handleStyleChange(nextValue, index)}
                                        />
                                    </div>
                                </td>
                                <td className='table-data p-1 border-b border-slate-100'>
                                    <input
                                        type="text"
                                        className="text-right rounded py-1 px-2 w-full table-data-input border border-slate-200 bg-slate-50 text-slate-700 cursor-not-allowed tabular-nums font-medium focus:outline-none"
                                        value={item?.maxCapacity || 0}
                                        readOnly
                                        disabled
                                        tabIndex={-1}
                                        title="Auto-filled from Style Master"
                                    />
                                </td>
                            </>}
                            <td className='table-data p-1 border-b border-slate-100'
                                onKeyDown={(e) => { if ((index == learningCurveItems.length - 1) && e.key == "Tab") { addNewGrid() } }}>
                                <input
                                    type="text"
                                    className="text-right rounded py-1 px-2 w-full table-data-input border border-slate-300 focus:outline-none focus:ring-1 focus:ring-emerald-500 font-medium"
                                    value={item?.percentage || ""}
                                    placeholder="0"
                                    onChange={(e) =>
                                        handleChange(e.target.value, index, "percentage")
                                    }
                                    disabled={readOnly}
                                />
                            </td>
                            <td className="table-data text-right pr-2 tabular-nums font-semibold text-slate-800 border-b border-slate-100">
                                {rowPcsList[index] || 0}
                            </td>

                            {!readOnly &&
                                <td className="table-data text-center p-1 border-b border-slate-100">
                                    <button
                                        tabIndex={-1}
                                        type='button'
                                        onClick={() => {
                                            deleteGrid(index)
                                        }}
                                        title="Delete Row"
                                        className='text-xs text-red-600 hover:text-red-800 p-1'>
                                        {DELETE}
                                    </button>
                                </td>
                            }
                        </tr>
                    )}
                </tbody>
                <tfoot className="sticky bottom-0 z-10 bg-slate-50 font-semibold text-slate-700 shadow-[0_-1px_0_0_rgba(203,213,225,1)]">
                    <tr>
                        <td className="table-data text-center py-2 bg-slate-50 border-t border-slate-300" colSpan={showStyle ? 4 : 2}>
                            Total Planned Pcs
                        </td>
                        <td className={`table-data text-right pr-2 py-2 tabular-nums font-bold bg-slate-50 border-t border-slate-300 ${totalCurvePcs > maxAllowedPcs ? 'text-red-600' : 'text-emerald-700'}`}>
                            {totalCurvePcs}
                        </td>
                        {!readOnly && <td className="table-data bg-slate-50 border-t border-slate-300"></td>}
                    </tr>
                </tfoot>
            </table>
        </div>
    )
}



export const LearningCurveInputGridStandalone = ({ readOnly }) => {
    const {
        currentOrder,
        setOrders,
        currentLine,
        setLearningCurvePopup
    } = useContext(CapacityPlannerContext)
    const [learningCurveItems, setLearningCurveItems] = useState([])

    function assignLearningCurve() {
        setOrders(orders => {
            const currentOrderIndex = orders.findIndex(o => parseInt(o.id) === parseInt(currentOrder?.id));
            let currentOrderLineIndex = -1;
            let newOrders = structuredClone(orders);
            if (currentOrderIndex != -1) {
                currentOrderLineIndex = orders[currentOrderIndex]['lines'].findIndex(l => parseInt(l.id) == parseInt(currentLine.id));
                if (currentOrderLineIndex != -1) {
                    newOrders[currentOrderIndex]["lines"][currentOrderLineIndex]["learningCurveItems"] = learningCurveItems.filter(i => i.percentage);
                } else {
                    newOrders[currentOrderIndex]["lines"].push({ id: currentLine.id, learningCurveItems })
                }
            }
            return newOrders;
        })
    }

    function handleDone() {
        assignLearningCurve();
        setLearningCurvePopup(false)
    }
    function handleCancel() {
        setLearningCurvePopup(false)
    }

    return (
        <div className='w-[300px]'>
            <LearningCurveInputGrid setLearningCurveItems={setLearningCurveItems} learningCurveItems={learningCurveItems} />
            <div className='flex justify-between mt-5'>
                <button type='button' onClick={handleDone} className='bg-blue-400 text-white'>Done</button>
                <button type='button' onClick={handleCancel} className='bg-red-400 text-white'>Cancel</button>
            </div>
        </div>
    )
}