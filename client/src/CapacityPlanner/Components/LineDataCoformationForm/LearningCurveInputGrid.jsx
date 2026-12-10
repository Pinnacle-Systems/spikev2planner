import React, { useContext, useEffect, useState } from 'react'
import { DELETE, PLUS } from '../../../Inputs'
import { CapacityPlannerContext } from '../../CapacityPlanner'
import { toast } from 'react-toastify'
import { useGetStyleQuery, useLazyGetStyleByIdQuery } from '../../../redux/services/StyleMasterService'
import SearchableTableCellSelect from '../../../Basic/ReusabelComponents/SearchableTableCellSelect'
import StyleMaster from '../../../Basic/Components/StyleMaster'

export const LearningCurveInputGrid = ({ setLearningCurveItems, learningCurveItems, readOnly, lineItems, setLineItems, line, showStyle = false }) => {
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
    } = useContext(CapacityPlannerContext)

    const capacity = (line || currentLine)?.capacity || 0;

    // PCS = Max Capacity x Learning Curve (%) / 100, calculated per row.
    // With styles shown, the row's own Max Capacity (from Style Master) is used. Without them
    // (read-only views of older schedules) rows that have no Max Capacity fall back to the line capacity.
    const getRowCapacity = (item) => {
        const rowCapacity = parseFloat(item?.maxCapacity);
        if (rowCapacity > 0) return rowCapacity;
        return showStyle ? 0 : capacity;
    };

    const getRowPcs = (item) => {
        const val = parseFloat(item?.percentage);
        if (isNaN(val) || val <= 0) return 0;
        return Math.round((val * getRowCapacity(item)) / 100);
    };

    const syncLineItemsPcs = (totalPcs) => {
        if (setLineItems && currentLine?.id) {
            setLineItems(prev =>
                (prev || []).map(item =>
                    parseInt(item.id) === parseInt(currentLine.id)
                        ? { ...item, pcs: totalPcs }
                        : item
                )
            );
        }
    };

    useEffect(() => {
        const currentOrderIndex = orders.findIndex(o => parseInt(o.id) === parseInt(currentOrder?.id));
        let currentOrderLineIndex = -1;
        let initialLearning = [{ percentage: 0 }];
        if (currentOrderIndex != -1) {
            currentOrderLineIndex = orders[currentOrderIndex]['lines'].findIndex(l => parseInt(l.id) == parseInt(currentLine.id));
            if (currentOrderLineIndex != -1) {
                const learning = orders[currentOrderIndex]["lines"][currentOrderLineIndex]["learningCurveItems"];
                if (learning && learning.length > 0) {
                    initialLearning = learning;
                }
            }
        }
        setLearningCurveItems(initialLearning);

        const initialTotalPcs = initialLearning.reduce((acc, item) => acc + getRowPcs(item), 0);
        if (initialTotalPcs > 0) {
            syncLineItemsPcs(initialTotalPcs);
        }
    }, []);

    const otherLinesPcs = (lineItems || [])
        .filter(i => parseInt(i.id) !== parseInt(currentLine?.id))
        .reduce((sum, item) => sum + (parseFloat(item.pcs) || 0), 0);
    const orderQuantity = parseFloat(currentOrder?.quantity) || 0;
    const maxAllowedPcs = Math.max(0, orderQuantity - otherLinesPcs);

    function deleteGrid(index) {
        const remainingItems = (learningCurveItems || []).filter((_, i) => i !== index);
        const newTotalPcs = remainingItems.reduce((acc, item) => acc + getRowPcs(item), 0);
        setLearningCurveItems(remainingItems);
        syncLineItemsPcs(newTotalPcs);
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
        const projectedItems = (learningCurveItems || []).map((item, i) =>
            i === index
                ? { ...item, styleId: style ? style.id : "", maxCapacity: style ? style.maxCapacity : "" }
                : item
        );
        const projectedTotalPcs = projectedItems.reduce((acc, item) => acc + getRowPcs(item), 0);
        if (projectedTotalPcs > maxAllowedPcs) {
            toast.warning(`Total pieces (${projectedTotalPcs}) cannot exceed order quantity (${orderQuantity})! Available: ${maxAllowedPcs}`);
            return;
        }
        setLearningCurveItems(projectedItems);
        syncLineItemsPcs(projectedTotalPcs);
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

            const projectedItems = (learningCurveItems || []).map((item, i) => {
                if (i === index) {
                    return { ...item, percentage: value };
                }
                return item;
            });

            const projectedTotalPcs = projectedItems.reduce((acc, item) => acc + getRowPcs(item), 0);

            if (projectedTotalPcs > maxAllowedPcs) {
                toast.warning(`Total pieces (${projectedTotalPcs}) cannot exceed order quantity (${orderQuantity})! Available: ${maxAllowedPcs}`);
                return;
            }

            setLearningCurveItems(projectedItems);
            syncLineItemsPcs(projectedTotalPcs);
        } else {
            setLearningCurveItems(prev => {
                const newItems = structuredClone(prev);
                newItems[index][field] = value;
                return newItems;
            });
        }
    }

    const totalCurvePcs = (learningCurveItems || []).reduce((acc, item) => acc + getRowPcs(item), 0);

    return (
        <div className="w-full min-w-0 max-h-52 overflow-auto rounded-lg border border-slate-300 shadow-xs bg-white">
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
                                {getRowPcs(item)}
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
                        <td className={`table-data text-right pr-2 py-2 tabular-nums font-bold bg-slate-50 border-t border-slate-300 ${totalCurvePcs > orderQuantity ? 'text-red-600' : 'text-emerald-700'}`}>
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